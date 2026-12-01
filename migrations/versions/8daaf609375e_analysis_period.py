"""Remember the requested unit and phase of new analyses."""
from alembic import op
import sqlalchemy as sa

revision = '8daaf609375e'
down_revision = '4c921eab7f10'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('ai_result', sa.Column('unit', sa.String(10)))
    op.add_column('ai_result', sa.Column('phase', sa.String(10)))


def downgrade():
    op.drop_column('ai_result','phase')
    op.drop_column('ai_result','unit')
