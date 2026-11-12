-- Trigram matching, so a company can be found by the words of its name in a city with no activity chosen. Additive:
-- older code does not use it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
