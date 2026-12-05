ALTER TABLE curriculum_concepts ADD COLUMN chapter INTEGER NOT NULL DEFAULT 1;
ALTER TABLE curriculum_concepts ADD COLUMN objectives_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE curriculum_concepts ADD COLUMN terms_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE curriculum_concepts ADD COLUMN pitfalls_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE curriculum_concepts ADD COLUMN formula TEXT;
