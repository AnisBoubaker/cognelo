import type { SubjectKnowledgeConcept } from "./api";

export function conceptSkills(concept: SubjectKnowledgeConcept) {
  return concept.skillRecords?.length
    ? concept.skillRecords.map((skill) => skill.title)
    : concept.skills.split(/\r?\n/).map((skill) => skill.trim()).filter(Boolean);
}

export function conceptMisconceptions(concept: SubjectKnowledgeConcept) {
  return concept.misconceptionRecords?.length
    ? concept.misconceptionRecords.map((item) => item.title)
    : (concept.misconceptions ?? []);
}
