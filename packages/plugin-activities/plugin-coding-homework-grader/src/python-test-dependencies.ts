// Executed in Judge0. This reads syntax and scope information without importing
// either project. The assembled project is executed by the ordinary test job.
export const pythonDependencyPreparation = String.raw`import ast
import builtins
import json
import pathlib
import symtable

plan = json.loads(pathlib.Path("plan.json").read_text())
target_path = plan["path"]
student_paths = set(plan["studentPaths"])
teacher_paths = set(plan["teacherPaths"])
protected = set(plan["protectedNames"])
target = ast.parse(plan["code"])
selected = {}
whole_modules = {}
seen = set()
modules = {}

def scope_symbols(source):
    return symtable.symtable(source, "<homework>", "exec")

def global_reads(source):
    names = set()
    queue = [scope_symbols(source)]
    while queue:
        scope = queue.pop()
        names.update(s.get_name() for s in scope.get_symbols() if s.is_global() and s.is_referenced())
        queue.extend(scope.get_children())
    return names

def assigned_names(target):
    if isinstance(target, ast.Name):
        return {target.id}
    if isinstance(target, (ast.Tuple, ast.List)):
        return set().union(*(assigned_names(value) for value in target.elts))
    return set()

def module(base, path):
    key = (base, path)
    if key not in modules:
        source = (pathlib.Path(base) / path).read_text()
        tree = ast.parse(source, filename=path)
        scope = scope_symbols(source)
        names = {s.get_name() for s in scope.get_symbols() if s.is_assigned() or s.is_imported() or s.is_namespace()}
        wildcard = any(isinstance(node, ast.ImportFrom) and any(alias.name == "*" for alias in node.names) for node in tree.body)
        modules[key] = (source, tree, names, wildcard)
    return modules[key]

def locate(path, name, level=0):
    fields = (name or "").split(".") if name else []
    containing = list(pathlib.PurePosixPath(path).parts[:-1])
    if level:
        if level > len(containing):
            return None
        roots = [containing[:len(containing) - level + 1] + fields]
    else:
        roots = [fields, list(pathlib.PurePosixPath(target_path).parts[:-1]) + fields]
    candidates = []
    for root in roots:
        if not root:
            continue
        prefix = "/".join(root)
        candidates.extend((prefix + "/__init__.py", prefix + ".py"))
    return next((path for path in candidates if path in teacher_paths),
                next((path for path in candidates if path in student_paths), None))

def local_import(path, node, member_uses):
    if isinstance(node, ast.Import):
        for alias in node.names:
            target_module = locate(path, alias.name)
            if target_module:
                binding = alias.asname or alias.name.split(".")[0]
                names = member_uses.get(binding, set())
                if names and target_module in teacher_paths:
                    for name in names:
                        select(target_module, name)
                else:
                    include_module(target_module)
        return
    target_module = locate(path, node.module, node.level)
    for alias in node.names:
        if alias.name == "*":
            continue
        if target_module:
            if target_module in teacher_paths:
                select(target_module, alias.name)
            else:
                include_module(target_module)
        if target_module is None or target_module.endswith("/__init__.py"):
            name = ".".join(part for part in (node.module, alias.name) if part)
            nested = locate(path, name, node.level)
            if nested:
                include_module(nested)

def include_module(path):
    if path in teacher_paths or path in whole_modules or path not in student_paths or path == target_path:
        return
    source, tree, names, wildcard = module("project", path)
    if names & protected or wildcard:
        return
    whole_modules[path] = source
    selected.pop(path, None)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            local_import(path, node, {})

def extract(source, statement):
    lines = source.splitlines(keepends=True)
    decorators = getattr(statement, "decorator_list", [])
    start = min([statement.lineno] + [node.lineno for node in decorators])
    return "".join(lines[start - 1:statement.end_lineno]).rstrip()

def declared_statements(path):
    source, tree, _, _ = module("project", path)
    for statement in tree.body:
        if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            yield {statement.name}, extract(source, statement), statement.lineno
        elif isinstance(statement, (ast.Assign, ast.AnnAssign)):
            targets = statement.targets if isinstance(statement, ast.Assign) else [statement.target]
            names = set().union(*(assigned_names(target) for target in targets))
            if names and all(isinstance(target, ast.Name) for target in targets):
                yield names, extract(source, statement), statement.lineno
        elif isinstance(statement, (ast.Import, ast.ImportFrom)):
            for alias in statement.names:
                if alias.name == "*" or isinstance(statement, ast.ImportFrom) and statement.module == "__future__":
                    continue
                if isinstance(statement, ast.Import):
                    node = ast.Import(names=[alias])
                else:
                    node = ast.ImportFrom(module=statement.module, level=statement.level, names=[alias])
                yield {alias.asname or alias.name.split(".")[0]}, ast.unparse(node), statement.lineno

declarations = {}

def select(path, name, member_uses=None):
    key = (path, name)
    if key in seen or path not in student_paths or path in whole_modules or name in vars(builtins):
        return
    seen.add(key)
    teacher_names, wildcard = module("reference", path)[2:] if path in teacher_paths else (set(), False)
    blocked = teacher_names | protected
    if name in blocked or wildcard:
        return
    if path not in declarations:
        declarations[path] = list(declared_statements(path))
    matches = [(names, code, line) for names, code, line in declarations[path] if name in names]
    if len(matches) != 1:
        return
    names, code, line = matches[0]
    if names & blocked:
        return
    for bound in names:
        seen.add((path, bound))
    selected.setdefault(path, {})[(line, code)] = code
    tree = ast.parse(code)
    if isinstance(tree.body[0], (ast.Import, ast.ImportFrom)):
        local_import(path, tree.body[0], {name: member_uses or set()})
    else:
        closure(path, code, tree)

def closure(path, source, tree):
    members = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
            members.setdefault(node.value.id, set()).add(node.attr)
    for name in sorted(global_reads(source)):
        select(path, name, members.get(name))
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            local_import(path, node, members)

closure(target_path, plan["code"], target)
target_statements = selected.pop(target_path, {})
line = plan["startLine"] or 0
before = "\n".join(code for (start, _), code in sorted(target_statements.items()) if start < line)
after = "\n".join(code for (start, _), code in sorted(target_statements.items()) if start >= line)
supplemental = {path: "\n".join(code for _, code in sorted(statements.items())) + "\n" for path, statements in selected.items()}
supplemental.update(whole_modules)
print(json.dumps({"before": before, "after": after, "files": [{"path": path, "text": text} for path, text in supplemental.items()]}))
`;
