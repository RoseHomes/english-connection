"""Create the private, versioned English Connection content schema."""

from alembic import op

revision = "0001_content"
down_revision = None
branch_labels = None
depends_on = None

DDL = (
    """CREATE TABLE english_connection.chapter (
    id VARCHAR(100) NOT NULL, 
    sequence INTEGER NOT NULL, 
    published_version VARCHAR(64), 
    PRIMARY KEY (id), 
    CONSTRAINT chapter_sequence_positive CHECK (sequence > 0), 
    UNIQUE (sequence)
)""",
    """CREATE TABLE english_connection.lexeme (
    id VARCHAR(64) NOT NULL, 
    spelling TEXT NOT NULL, 
    part_of_speech TEXT NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT lexeme_form_unique UNIQUE (spelling, part_of_speech)
)""",
    """CREATE TABLE english_connection.chapter_version (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_hash VARCHAR(64) NOT NULL, 
    source_path TEXT NOT NULL, 
    schema_version VARCHAR(40) NOT NULL, 
    adapter_version INTEGER NOT NULL, 
    public_metadata JSONB NOT NULL, 
    source_payload JSONB NOT NULL, 
    imported_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (chapter_id, version_id), 
    CONSTRAINT chapter_source_revision_unique UNIQUE (chapter_id, source_hash, adapter_version), 
    FOREIGN KEY(chapter_id) REFERENCES english_connection.chapter (id)
)""",
    """CREATE TABLE english_connection.assessment (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT assessment_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.dialogue (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT dialogue_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.lesson (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT lesson_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.letter (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT letter_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.lexical_sense (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    lexeme_id VARCHAR(64) NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT lexical_sense_position_unique UNIQUE (chapter_id, version_id, position), 
    FOREIGN KEY(lexeme_id) REFERENCES english_connection.lexeme (id)
)""",
    """CREATE TABLE english_connection.media (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    state VARCHAR(30) NOT NULL, 
    text_hash VARCHAR(64) NOT NULL, 
    locale VARCHAR(30), 
    voice TEXT, 
    generation_version TEXT, 
    storage_key TEXT, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    CONSTRAINT media_state_valid CHECK (state IN ('pending', 'unavailable', 'ready', 'failed')), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT media_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.prerequisite (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    target_id VARCHAR(100) NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, target_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id)
)""",
    """CREATE TABLE english_connection.reading (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT reading_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.review_set (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT review_set_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE TABLE english_connection.activity (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    lesson_id VARCHAR(100) NOT NULL, 
    resource_id VARCHAR(100), 
    audio_id VARCHAR(100), 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id, lesson_id) REFERENCES english_connection.lesson (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id, resource_id) REFERENCES english_connection.reading (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id, audio_id) REFERENCES english_connection.media (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT activity_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """CREATE INDEX activity_lesson_idx ON english_connection.activity (chapter_id, version_id, lesson_id)""",
    """CREATE TABLE english_connection.example (
    chapter_id VARCHAR(100) NOT NULL, 
    version_id VARCHAR(64) NOT NULL, 
    source_id VARCHAR(100) NOT NULL, 
    position INTEGER NOT NULL, 
    payload JSONB NOT NULL, 
    vocabulary_id VARCHAR(100), 
    PRIMARY KEY (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id, vocabulary_id) REFERENCES english_connection.lexical_sense (chapter_id, version_id, source_id), 
    FOREIGN KEY(chapter_id, version_id) REFERENCES english_connection.chapter_version (chapter_id, version_id), 
    CONSTRAINT example_position_unique UNIQUE (chapter_id, version_id, position)
)""",
    """ALTER TABLE english_connection.chapter ADD CONSTRAINT chapter_published_version_fk FOREIGN KEY(id, published_version) REFERENCES english_connection.chapter_version (chapter_id, version_id)""",
    """REVOKE ALL ON SCHEMA english_connection FROM PUBLIC""",
    """REVOKE ALL ON ALL TABLES IN SCHEMA english_connection FROM PUBLIC""",
)


def upgrade():
    for statement in DDL:
        op.execute(statement)


def downgrade():
    raise RuntimeError("Destructive downgrade requires an explicitly reviewed restoration plan")
