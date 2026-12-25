CREATE TABLE IF NOT EXISTS conversations (
    id BIGSERIAL PRIMARY KEY,
    phone TEXT UNIQUE NOT NULL,
    language VARCHAR(5) DEFAULT 'ru',
    stage VARCHAR(40) DEFAULT 'greeting',
    request_type TEXT,
    customer_name TEXT,
    description TEXT,
    preferred_date TEXT,
    preferred_time TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
