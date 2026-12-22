"""Relational identities and private versioned payloads for the source inventory."""
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

SCHEMA = "english_connection"
metadata = sa.MetaData(schema=SCHEMA)


def fk(table, column):
    return f"{SCHEMA}.{table}.{column}"


chapters = sa.Table(
    "chapter", metadata,
    sa.Column("id", sa.String(100), primary_key=True),
    sa.Column("sequence", sa.Integer, nullable=False, unique=True),
    sa.Column("published_version", sa.String(64)),
    sa.CheckConstraint("sequence > 0", name="chapter_sequence_positive"),
    sa.ForeignKeyConstraint(["id", "published_version"], [fk("chapter_version", "chapter_id"),
                            fk("chapter_version", "version_id")], name="chapter_published_version_fk",
                            use_alter=True),
)

versions = sa.Table(
    "chapter_version", metadata,
    sa.Column("chapter_id", sa.ForeignKey(fk("chapter", "id")), primary_key=True),
    sa.Column("version_id", sa.String(64), primary_key=True),
    sa.Column("source_hash", sa.String(64), nullable=False),
    sa.Column("source_path", sa.Text, nullable=False),
    sa.Column("schema_version", sa.String(40), nullable=False),
    sa.Column("adapter_version", sa.Integer, nullable=False),
    sa.Column("public_metadata", JSONB, nullable=False),
    sa.Column("source_payload", JSONB, nullable=False),
    sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    sa.UniqueConstraint("chapter_id", "source_hash", "adapter_version", name="chapter_source_revision_unique"),
)

lexemes = sa.Table(
    "lexeme", metadata,
    sa.Column("id", sa.String(64), primary_key=True),
    sa.Column("spelling", sa.Text, nullable=False),
    sa.Column("part_of_speech", sa.Text, nullable=False),
    sa.UniqueConstraint("spelling", "part_of_speech", name="lexeme_form_unique"),
)


def scoped_fk(column, table):
    return sa.ForeignKeyConstraint(
        ["chapter_id", "version_id", column],
        [fk(table, key) for key in ("chapter_id", "version_id", "source_id")],
    )


def records(name, *columns):
    return sa.Table(
        name, metadata,
        sa.Column("chapter_id", sa.String(100), primary_key=True),
        sa.Column("version_id", sa.String(64), primary_key=True),
        sa.Column("source_id", sa.String(100), primary_key=True),
        sa.Column("position", sa.Integer, nullable=False),
        sa.Column("payload", JSONB, nullable=False),
        sa.ForeignKeyConstraint(["chapter_id", "version_id"],
                                [fk("chapter_version", "chapter_id"), fk("chapter_version", "version_id")]),
        sa.UniqueConstraint("chapter_id", "version_id", "position", name=f"{name}_position_unique"),
        *columns,
    )


lessons = records("lesson")
media = records(
    "media",
    sa.Column("state", sa.String(30), nullable=False),
    sa.Column("text_hash", sa.String(64), nullable=False),
    sa.Column("locale", sa.String(30)),
    sa.Column("voice", sa.Text),
    sa.Column("generation_version", sa.Text),
    sa.Column("storage_key", sa.Text),
    sa.CheckConstraint("state IN ('pending', 'unavailable', 'ready', 'failed')", name="media_state_valid"),
)
senses = records("lexical_sense", sa.Column("lexeme_id", sa.ForeignKey(fk("lexeme", "id")), nullable=False))
examples = records("example", sa.Column("vocabulary_id", sa.String(100)), scoped_fk("vocabulary_id", "lexical_sense"))
letters = records("letter")
dialogues = records("dialogue")
readings = records("reading")
exercises = records(
    "activity",
    sa.Column("lesson_id", sa.String(100), nullable=False),
    sa.Column("resource_id", sa.String(100)),
    sa.Column("audio_id", sa.String(100)),
    scoped_fk("lesson_id", "lesson"), scoped_fk("resource_id", "reading"), scoped_fk("audio_id", "media"),
    sa.Index("activity_lesson_idx", "chapter_id", "version_id", "lesson_id"),
)
assessments = records("assessment")
reviews = records("review_set")
prerequisites = sa.Table(
    "prerequisite", metadata,
    sa.Column("chapter_id", sa.String(100), primary_key=True),
    sa.Column("version_id", sa.String(64), primary_key=True),
    sa.Column("target_id", sa.String(100), primary_key=True),
    sa.ForeignKeyConstraint(["chapter_id", "version_id"],
                            [fk("chapter_version", "chapter_id"), fk("chapter_version", "version_id")]),
)

placement_attempts = sa.Table(
    "placement_attempt", metadata,
    sa.Column("id", sa.Uuid, primary_key=True),
    sa.Column("user_id", sa.Uuid),
    sa.Column("guest_id", sa.Text),
    sa.Column("started_at", sa.DateTime(timezone=True)),
    sa.Column("finished_at", sa.DateTime(timezone=True)),
    sa.Column("bank_version", sa.Integer),
    sa.Column("items", JSONB),
    sa.Column("result", JSONB),
    sa.Column("chosen_chapter", sa.ForeignKey(fk("chapter", "id"))),
)
