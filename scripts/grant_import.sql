-- Run as schema owner after the administrator has provisioned ec_import.
BEGIN;
GRANT USAGE ON SCHEMA english_connection TO ec_import;
GRANT SELECT (id, sequence, published_version), INSERT (id, sequence), UPDATE (published_version)
    ON english_connection.chapter TO ec_import;
GRANT SELECT (chapter_id, version_id, source_payload), INSERT
    ON english_connection.chapter_version TO ec_import;
GRANT INSERT ON english_connection.lexeme, english_connection.lesson, english_connection.media,
    english_connection.lexical_sense, english_connection.example, english_connection.letter,
    english_connection.dialogue, english_connection.reading, english_connection.activity,
    english_connection.assessment, english_connection.review_set, english_connection.prerequisite TO ec_import;
COMMIT;
