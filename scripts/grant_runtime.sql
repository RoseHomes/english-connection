-- Run as schema owner after the administrator has provisioned ec_runtime.
-- The FastAPI role needs no access to the private raw chapter archive.
BEGIN;
GRANT USAGE ON SCHEMA english_connection TO ec_runtime;
GRANT SELECT (id, sequence, published_version) ON english_connection.chapter TO ec_runtime;
GRANT SELECT (chapter_id, version_id, public_metadata) ON english_connection.chapter_version TO ec_runtime;
GRANT SELECT ON english_connection.lesson, english_connection.lexical_sense,
    english_connection.example, english_connection.dialogue, english_connection.reading,
    english_connection.activity, english_connection.assessment, english_connection.prerequisite
    TO ec_runtime;
GRANT SELECT (chapter_id, version_id, source_id, state, storage_key) ON english_connection.media TO ec_runtime;
GRANT SELECT, INSERT ON english_connection.learning_event TO ec_runtime;
GRANT USAGE ON SEQUENCE english_connection.learning_event_cursor_seq TO ec_runtime;
GRANT SELECT, INSERT ON english_connection.placement_attempt TO ec_runtime;
GRANT UPDATE (user_id, guest_id, finished_at, items, result, chosen_chapter)
    ON english_connection.placement_attempt TO ec_runtime;
COMMIT;
