"""Keep recoverable reflections in the trash."""
from alembic import op
import sqlalchemy as sa

revision = '781bc380a2c4'
down_revision = '720b61cd43a8'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reflection', sa.Column('deleted_at', sa.DateTime(timezone=True)))


def downgrade():
    op.drop_column('reflection', 'deleted_at')
