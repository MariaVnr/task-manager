exports.up = (pgm) => {
  pgm.noTransaction();
  pgm.sql('DROP INDEX CONCURRENTLY IF EXISTS tasks_user_status_deadline_idx');
  pgm.sql(
    'CREATE INDEX CONCURRENTLY tasks_user_status_deadline_idx ON tasks (user_id, status, deadline)',
  );
};

exports.down = (pgm) => {
  pgm.noTransaction();
  pgm.sql('DROP INDEX CONCURRENTLY IF EXISTS tasks_user_status_deadline_idx');
};
