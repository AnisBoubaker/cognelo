export function homeworkSourceLanguage(path: string) {
  if (/\.(c|h)$/i.test(path)) return "c";
  if (/\.py$/i.test(path)) return "python";
  return null;
}
