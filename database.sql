CREATE TABLE IF NOT EXISTS customers (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    language VARCHAR(5) DEFAULT 'ru',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_requests (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT REFERENCES customers(id),
    request_type TEXT NOT NULL,
    description TEXT NOT NULL,
    estimated_price NUMERIC(12,2),
    status VARCHAR(30) DEFAULT 'pending',
    preferred_date TEXT,
    preferred_time TEXT,
    admin_approved BOOLEAN DEFAULT FALSE,
    admin_seen BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
