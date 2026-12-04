CREATE TABLE workflow_edges (
    workflow_id TEXT NOT NULL,
    edge_id TEXT NOT NULL,
    position INTEGER NOT NULL CHECK(position >= 0),
    from_node_id TEXT NOT NULL,
    to_node_id TEXT NOT NULL,
    port_type TEXT NOT NULL CHECK(port_type IN ('text', 'image', 'file')),
    branch TEXT CHECK(branch IS NULL OR branch IN ('yes', 'no')),
    CHECK(from_node_id <> to_node_id),
    PRIMARY KEY(workflow_id, edge_id),
    FOREIGN KEY(workflow_id, from_node_id) REFERENCES workflow_nodes(workflow_id, node_id) ON DELETE CASCADE,
    FOREIGN KEY(workflow_id, to_node_id) REFERENCES workflow_nodes(workflow_id, node_id) ON DELETE CASCADE
  );

CREATE TABLE workflow_github_actions (
    action_key TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    run_id TEXT REFERENCES workflow_runs(run_id) ON DELETE CASCADE,
    step_id TEXT NOT NULL,
    repository TEXT NOT NULL,
    number INTEGER CHECK(number IS NULL OR number >= 1),
    action TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('sending', 'done')),
    object_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE workflow_github_deliveries (
    workflow_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    delivery_id TEXT NOT NULL,
    event TEXT NOT NULL,
    repository TEXT,
    number INTEGER CHECK(number IS NULL OR number >= 1),
    pull_request INTEGER CHECK(pull_request IS NULL OR pull_request IN (0, 1)),
    title TEXT,
    received_at TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK(outcome IN ('started', 'waiting', 'skipped')),
    reason TEXT CHECK(reason IS NULL OR reason IN ('filter', 'self', 'chain', 'offline', 'refused')),
    run_id TEXT,
    payload TEXT,
    caused_by_bot INTEGER NOT NULL DEFAULT 0 CHECK(caused_by_bot IN (0, 1)),
    CHECK((repository IS NULL) = (number IS NULL) AND (number IS NULL) = (pull_request IS NULL)
      AND (number IS NULL) = (title IS NULL)),
    CHECK((outcome = 'skipped') = (reason IS NOT NULL)),
    CHECK(payload IS NULL OR outcome = 'waiting'),
    PRIMARY KEY(workflow_id, node_id, delivery_id),
    FOREIGN KEY(workflow_id, node_id) REFERENCES workflow_nodes(workflow_id, node_id) ON DELETE CASCADE
  );

CREATE TABLE workflow_github_runs (
    run_id TEXT PRIMARY KEY REFERENCES workflow_runs(run_id) ON DELETE CASCADE,
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    node_id TEXT NOT NULL,
    delivery_id TEXT,
    repository TEXT NOT NULL,
    number INTEGER NOT NULL CHECK(number >= 1),
    pull_request INTEGER NOT NULL CHECK(pull_request IN (0, 1)),
    title TEXT NOT NULL,
    caused_by_bot INTEGER NOT NULL CHECK(caused_by_bot IN (0, 1)),
    started_at TEXT NOT NULL
  );

CREATE TABLE workflow_nodes (
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    node_id TEXT NOT NULL,
    position INTEGER NOT NULL CHECK(position >= 0),
    kind TEXT NOT NULL CHECK(kind IN ('text', 'prompt', 'asset', 'llm', 'agent', 'image', 'trigger', 'condition',
      'approval', 'output', 'note', 'shape')),
    agent_id TEXT,
    x REAL NOT NULL,
    y REAL NOT NULL,
    width REAL,
    height REAL,
    font REAL,
    locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0, 1)),
    fields_json TEXT NOT NULL CHECK(json_valid(fields_json)),
    schedule_json TEXT CHECK(schedule_json IS NULL OR (kind = 'trigger' AND json_valid(schedule_json))),
    PRIMARY KEY(workflow_id, node_id)
  );

CREATE TABLE workflow_output_deliveries (
    step_id TEXT PRIMARY KEY REFERENCES workflow_steps(step_id) ON DELETE CASCADE,
    connection_id TEXT NOT NULL REFERENCES projection_messaging_connections(connection_id),
    place_id TEXT NOT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'sending', 'sent', 'failed', 'uncertain')),
    reason TEXT,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
    sent_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE "workflow_runs" (
      run_id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
      number INTEGER NOT NULL CHECK(number >= 1),
      trigger_node_id TEXT,
      from_node_id TEXT,
      source TEXT NOT NULL CHECK(source IN ('manual', 'schedule', 'webhook', 'github', 'discord', 'telegram', 'slack')),
      scheduled_for TEXT,
      idempotency_key TEXT NOT NULL,
      graph_revision INTEGER NOT NULL CHECK(graph_revision >= 0),
      graph_json TEXT NOT NULL CHECK(json_valid(graph_json)),
      payload TEXT,
      status TEXT NOT NULL CHECK(status IN ('running', 'approval', 'stopping', 'done', 'failed', 'stopped')),
      error TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(workflow_id, number),
      UNIQUE(workflow_id, idempotency_key)
    );

CREATE TABLE workflow_steps (
    step_id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    run_id TEXT REFERENCES workflow_runs(run_id) ON DELETE CASCADE,
    node_id TEXT NOT NULL,
    attempt INTEGER NOT NULL CHECK(attempt >= 1),
    request_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('prompt', 'asset', 'llm', 'agent', 'image', 'trigger', 'condition', 'approval',
      'output')),
    agent_id TEXT,
    status TEXT NOT NULL CHECK(status IN ('running', 'approval', 'done', 'failed', 'stopped', 'skipped')),
    delivery_id TEXT,
    turn_id TEXT,
    input TEXT NOT NULL DEFAULT '',
    output TEXT,
    branch TEXT CHECK(branch IS NULL OR branch IN ('yes', 'no')),
    error TEXT,
    started_at TEXT,
    ended_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL, settings_json TEXT CHECK(settings_json IS NULL OR json_valid(settings_json)), sources_json TEXT CHECK(sources_json IS NULL OR json_valid(sources_json)),
    UNIQUE(workflow_id, request_id)
  );

CREATE TABLE workflow_trigger_webhooks (
    workflow_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    route_id TEXT NOT NULL UNIQUE,
    secret_ciphertext TEXT NOT NULL,
    url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(workflow_id, node_id),
    FOREIGN KEY(workflow_id, node_id) REFERENCES workflow_triggers(workflow_id, node_id) ON DELETE CASCADE
  );

CREATE TABLE workflow_triggers (
    workflow_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('manual', 'schedule', 'webhook')),
    timezone TEXT,
    schedule_json TEXT CHECK(schedule_json IS NULL OR json_valid(schedule_json)),
    next_due_at TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(workflow_id, node_id),
    FOREIGN KEY(workflow_id, node_id) REFERENCES workflow_nodes(workflow_id, node_id) ON DELETE CASCADE
  );

CREATE TABLE workflow_versions (
    version_id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    graph_revision INTEGER NOT NULL CHECK(graph_revision >= 0),
    kind TEXT NOT NULL CHECK(kind IN ('auto', 'restore', 'run')),
    graph_json TEXT NOT NULL CHECK(json_valid(graph_json)),
    created_at TEXT NOT NULL
  );

CREATE TABLE workflow_webhook_receipts (
    receipt_id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL REFERENCES workflows(workflow_id) ON DELETE CASCADE,
    node_id TEXT NOT NULL,
    delivery_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('started', 'ignored')),
    reason TEXT CHECK(reason IS NULL OR reason IN ('busy', 'refused')),
    run_id TEXT,
    received_at TEXT NOT NULL,
    UNIQUE(workflow_id, node_id, delivery_id)
  );

CREATE TABLE workflows (
    workflow_id TEXT PRIMARY KEY,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    graph_revision INTEGER NOT NULL DEFAULT 0 CHECK(graph_revision >= 0),
    strokes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(strokes_json)),
    next_run_number INTEGER NOT NULL DEFAULT 1 CHECK(next_run_number >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  , paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0, 1)));

CREATE INDEX workflow_edges_from ON workflow_edges(workflow_id, from_node_id);

CREATE INDEX workflow_edges_to ON workflow_edges(workflow_id, to_node_id);

CREATE INDEX workflow_github_actions_item ON workflow_github_actions(repository, number, created_at);

CREATE INDEX workflow_github_actions_run ON workflow_github_actions(run_id);

CREATE INDEX workflow_github_deliveries_recent
    ON workflow_github_deliveries(workflow_id, node_id, received_at DESC);

CREATE INDEX workflow_github_deliveries_waiting
    ON workflow_github_deliveries(workflow_id, repository, number, received_at) WHERE outcome = 'waiting';

CREATE INDEX workflow_github_runs_item
    ON workflow_github_runs(repository, number, started_at);

CREATE INDEX workflow_github_runs_workflow ON workflow_github_runs(workflow_id);

CREATE INDEX workflow_nodes_agent ON workflow_nodes(agent_id) WHERE agent_id IS NOT NULL;

CREATE INDEX workflow_runs_open
    ON workflow_runs(status) WHERE status IN ('running', 'approval', 'stopping');

CREATE INDEX workflow_runs_recent ON workflow_runs(workflow_id, started_at DESC, run_id);

CREATE INDEX workflow_steps_agent ON workflow_steps(agent_id) WHERE agent_id IS NOT NULL;

CREATE UNIQUE INDEX workflow_steps_attempt
    ON workflow_steps(run_id, node_id, attempt) WHERE run_id IS NOT NULL;

CREATE UNIQUE INDEX workflow_steps_delivery
    ON workflow_steps(delivery_id) WHERE delivery_id IS NOT NULL;

CREATE INDEX workflow_steps_open
    ON workflow_steps(status) WHERE status IN ('running', 'approval');

CREATE INDEX workflow_steps_solo
    ON workflow_steps(workflow_id, created_at DESC, step_id) WHERE run_id IS NULL;

CREATE INDEX workflow_triggers_due
    ON workflow_triggers(next_due_at) WHERE next_due_at IS NOT NULL;

CREATE INDEX workflow_versions_recent ON workflow_versions(workflow_id, created_at DESC, version_id);

CREATE INDEX workflow_webhook_receipts_received ON workflow_webhook_receipts(received_at);
CREATE TABLE projection_messaging_connections (
    connection_id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    workspace_name TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
    bot_user_id TEXT,
    app_id TEXT,
    orchestrator_agent_id TEXT,
    last_error_code TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(platform, workspace_id)
  );

CREATE TABLE projection_webhook_route_revocations (
    route_id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
  );

