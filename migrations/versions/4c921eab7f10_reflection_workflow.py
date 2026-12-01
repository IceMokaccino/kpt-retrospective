"""Link reflection sources and track goal practice across periods."""
from alembic import op
import sqlalchemy as sa

revision = '4c921eab7f10'
down_revision = '2e0758db4be3'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reflection', sa.Column('template_name', sa.String(60)))
    op.add_column('reflection', sa.Column('citations', sa.JSON(), nullable=False, server_default='[]'))
    op.add_column('goal', sa.Column('reflection_id', sa.Integer(), sa.ForeignKey('reflection.id', ondelete='SET NULL')))
    op.add_column('goal', sa.Column('parent_id', sa.Integer(), sa.ForeignKey('goal.id', ondelete='SET NULL')))
    op.create_unique_constraint('uq_goal_parent', 'goal', ['parent_id'])
    op.add_column('goal', sa.Column('target', sa.Integer()))
    op.add_column('goal', sa.Column('practice_days', sa.JSON(), nullable=False, server_default='[]'))
    op.add_column('goal', sa.Column('effect', sa.String(12)))
    op.add_column('goal', sa.Column('closed', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    for column in ('closed', 'effect', 'practice_days', 'target', 'parent_id', 'reflection_id'):
        op.drop_column('goal', column)
    op.drop_column('reflection', 'citations')
    op.drop_column('reflection', 'template_name')
