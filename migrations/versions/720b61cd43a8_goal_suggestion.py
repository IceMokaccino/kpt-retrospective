"""Identify the analysis suggestion adopted as a goal."""
from alembic import op
import sqlalchemy as sa

revision = '720b61cd43a8'
down_revision = '8daaf609375e'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('goal', sa.Column('suggestion_index', sa.Integer()))
    conn = op.get_bind()
    goals = conn.execute(sa.text("""
        SELECT g.id, g.source_id, g.content, a.payload FROM goal g
        JOIN ai_result a ON a.id = g.source_id
        WHERE g.parent_id IS NULL AND a.kind = 'analysis' ORDER BY g.id
    """)).mappings()
    adopted = set()
    for goal in goals:
        suggestions = goal['payload'].get('suggested_goals', [])
        matches = [i for i, item in enumerate(suggestions) if item.get('content') == goal['content']]
        if len(suggestions) == 1:
            matches = [0]
        if len(matches) != 1:
            continue
        key = (goal['source_id'], matches[0])
        if key in adopted:
            continue
        adopted.add(key)
        conn.execute(sa.text('UPDATE goal SET suggestion_index = :idx WHERE id = :id'),
                     {'idx': matches[0], 'id': goal['id']})
    op.create_unique_constraint('uq_goal_suggestion', 'goal', ['source_id', 'suggestion_index'])


def downgrade():
    op.drop_constraint('uq_goal_suggestion', 'goal', type_='unique')
    op.drop_column('goal', 'suggestion_index')
