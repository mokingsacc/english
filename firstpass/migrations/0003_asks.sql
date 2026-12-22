-- 0003_asks.sql: the jobs the chat asks of her open First Pass page (src/worker/store/asks.js), for what takes more
-- computing than one call to the server has: truck turns, earthwork, a design search, typed commands, a picture.
--
-- asks: one row while a connector call waits for its answer; the call deletes the row when it has it, and any row older
--   than ten minutes is deleted when the next one is made. kind and args: the job (public/js/app/asks/). state: new
--   (no page has it), taken (a page works on it), done or failed (answer: the job's JSON, or why it failed in words).
CREATE TABLE asks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  args TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'taken', 'done', 'failed')),
  answer TEXT,
  made_at INTEGER NOT NULL
);
CREATE INDEX ix_asks_user ON asks (user_id, state, made_at);

-- deleted_at: when she deleted the project; null while it is hers to open. A deleted one can be put back for 30 days
--   (src/worker/store/projects.js) and is then removed for good.
ALTER TABLE projects ADD COLUMN deleted_at INTEGER;
