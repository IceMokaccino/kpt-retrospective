"""Keep the layout used to write each reflection."""
from alembic import op
import sqlalchemy as sa

revision = 'b135a0730f94'
down_revision = '781bc380a2c4'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reflection', sa.Column('uses_kpt', sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade():
    op.drop_column('reflection', 'uses_kpt')
