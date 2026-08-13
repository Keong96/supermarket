CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(100),
    phone VARCHAR(20),
    address TEXT,
    is_admin BOOLEAN DEFAULT FALSE,
    status BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    sort_order INTEGER DEFAULT 0,
    status BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) UNIQUE NOT NULL,
    description TEXT,
    image_url VARCHAR(255),
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    buy_price NUMERIC(10, 2) NOT NULL CHECK (buy_price >= 0),
    sell_price NUMERIC(10, 2) NOT NULL CHECK (sell_price >= 0),
    stock INTEGER NOT NULL CHECK (stock >= 0),
    status BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    order_sn VARCHAR(255) UNIQUE NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
    shipping_address TEXT NOT NULL,
    order_status VARCHAR(50) DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    UNIQUE (order_id, product_id)
);

INSERT INTO users (username, password, name, is_admin, status, phone, address)
VALUES ('admin', crypt('qwer1234', gen_salt('bf')), '系统管理员', TRUE, TRUE, '13800138000', '系统总部')
ON CONFLICT (username) DO NOTHING;

INSERT INTO users (username, password, name, is_admin, status, phone, address)
VALUES ('demo', crypt('qwer1234', gen_salt('bf')), '演示用户', FALSE, TRUE, '13900139000', '演示小区A栋101室')
ON CONFLICT (username) DO NOTHING;

INSERT INTO categories (name, sort_order, status) VALUES
('饮料', 1, TRUE),
('零食', 2, TRUE),
('日用品', 3, TRUE),
('水果', 4, TRUE),
('调味品', 5, TRUE),
('食品', 6, TRUE),
('酒水', 7, TRUE)
ON CONFLICT (name) DO NOTHING;

INSERT INTO products (name, description, image_url, category_id, buy_price, sell_price, stock, status) VALUES
('可口可乐', '经典碳酸饮料', '/uploads/coke.jpg', (SELECT id FROM categories WHERE name = '饮料'), 2.50, 3.50, 100, TRUE),
('薯片', '原味薯片', '/uploads/chips.jpg', (SELECT id FROM categories WHERE name = '零食'), 4.00, 6.00, 80, TRUE),
('牙膏', '清新口气牙膏', '/uploads/toothpaste.jpg', (SELECT id FROM categories WHERE name = '日用品'), 8.00, 12.00, 50, TRUE),
('苹果', '新鲜红富士苹果', '/uploads/apple.jpg', (SELECT id FROM categories WHERE name = '水果'), 3.00, 5.00, 200, TRUE)
ON CONFLICT (name) DO NOTHING;