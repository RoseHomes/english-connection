"""Explicitly exclude Supabase API roles from the private application schema."""

from alembic import op

revision = "0002_private_acl"
down_revision = "0001_content"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        DO $acl$
        DECLARE
            managed_role name;
        BEGIN
            FOR managed_role IN
                SELECT rolname FROM pg_roles
                WHERE rolname IN ('anon', 'authenticated', 'service_role', 'authenticator')
            LOOP
                EXECUTE format('REVOKE ALL ON SCHEMA english_connection FROM %I', managed_role);
                EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA english_connection FROM %I', managed_role);
            END LOOP;
        END;
        $acl$
    """)


def downgrade():
    raise RuntimeError("Reinstating managed roles' grants requires a separately reviewed privilege plan")
