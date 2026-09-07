CREATE TABLE IF NOT EXISTS messages (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	text TEXT NOT NULL,
	user_id TEXT NOT NULL,
	ip TEXT NOT NULL,
	asn TEXT NOT NULL,
	recipient_ip TEXT,
	type TEXT NOT NULL DEFAULT 'msg' CHECK (
		type IN ('msg', 'dlt', 'pvt', 'adm', 'ref', 'bot')
	),
	time INTEGER NOT NULL,
	"file" TEXT,
	filedata TEXT,
	image_width INTEGER,
	image_height INTEGER,
	thumb_width INTEGER,
	thumb_height INTEGER,
	avatar TEXT
);

CREATE INDEX IF NOT EXISTS idx_messages_ip_time ON messages (ip, time);
