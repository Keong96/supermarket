require('dotenv').config();

const express = require('express');
const { Pool } = require('pg');
const bodyParser = require('body-parser');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const port = process.env.PORT || 3000;

// ===============================================
// 1. 数据库连接配置
// ===============================================
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// 测试数据库连接
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('Error connecting to the database:', err);
  } else {
    console.log('Database connected successfully at:', res.rows[0].now);
  }
});

// ===============================================
// 2. Express 中间件设置
// ===============================================
app.set('view engine', 'ejs');                  // 设置 EJS 为模板引擎
app.set('views', path.join(__dirname, 'views')); // 设置 EJS 模板文件路径

app.use(bodyParser.json());                     // 解析 JSON 格式的请求体
app.use(bodyParser.urlencoded({ extended: true })); // 解析 URL-encoded 格式的请求体
app.use(cookieParser());                        // 解析 Cookie

// 静态文件服务：将 'uploads' 目录公开，用于访问上传的图片
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR);
}
app.use('/uploads', express.static(UPLOADS_DIR));

// ===============================================
// 3. 文件上传配置 (Multer)
// ===============================================
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        // 确保 uploads 目录存在
        if (!fs.existsSync(UPLOADS_DIR + '/products')) {
            fs.mkdirSync(UPLOADS_DIR + '/products');
        }
        cb(null, UPLOADS_DIR + '/products'); // 图片上传到 /uploads/products 目录
    },
    filename: function (req, file, cb) {
        // 自定义文件名：例如 product_ID_时间戳.ext
        // 在实际业务中，产品ID可能在上传文件后才生成，这里简化处理，可能需要调整
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, file.fieldname + '-' + uniqueSuffix + ext);
    }
});
const upload = multer({ storage: storage });

// ===============================================
// 4. JWT 认证相关函数
// ===============================================
const JWT_SECRET = process.env.JWT_SECRET || 'a_very_secret_key_for_jwt'; // 从环境变量获取或使用默认值
const TOKEN_EXPIRATION = '1h'; // Token 过期时间

// 生成 JWT Token
function generateToken(user) {
    return jwt.sign(
        { id: user.id, username: user.username, is_admin: user.is_admin },
        JWT_SECRET,
        { expiresIn: TOKEN_EXPIRATION }
    );
}

// 验证 JWT Token 中间件
function authenticateToken(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    return res.redirect('/')
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
      if (err) {
        res.clearCookie('token');
        return res.redirect('/');
      }
      req.user = user;
      next();
  });
}

// 仅管理员访问中间件
function authorizeAdmin(req, res, next) {
    if (!req.user || !req.user.is_admin) {
        return res.status(403).render('error', { message: 'Access Denied: Admin only.' });
    }
    next();
}

// ===============================================
// 5. 页面渲染路由 (使用 EJS)
// ===============================================

// 登录页面
app.get('/', (req, res) => {
  res.render('login');
});

// 注册页面
app.get('/register', (req, res) => {
  res.render('register');
});

app.get('/orders', authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT o.*, 
                    COALESCE(
                        json_agg(
                            json_build_object(
                                'product_name', p.name,
                                'image_url', p.image_url,
                                'quantity', oi.quantity,
                                'item_price', oi.price
                            )
                        ) FILTER (WHERE oi.id IS NOT NULL), '[]'
                    ) AS items
             FROM orders o
             LEFT JOIN order_items oi ON o.id = oi.order_id
             LEFT JOIN products p ON oi.product_id = p.id
             WHERE o.user_id = $1 AND o.deleted_at IS NULL
             GROUP BY o.id
             ORDER BY o.created_at DESC`,
            [req.user.id]
        );

        // 直接带数据渲染 orders.ejs
        res.render('order', { 
            user: req.user, 
            orders: result.rows 
        });
    } catch (err) {
        console.error('获取订单页面失败:', err);
        res.status(500).render('error', { message: '无法加载订单列表' });
    }
});

// 用户个人资料页
app.get('/profile', authenticateToken, async (req, res) => {
    try {
        const userResult = await pool.query('SELECT id, username, name, phone, address FROM users WHERE id = $1 AND deleted_at IS NULL', [req.user.id]);
        if (userResult.rows.length === 0) {
            return res.status(404).render('error', { message: '用户未找到' });
        }
        res.render('profile', { user: userResult.rows[0] });
    } catch (err) {
        console.error('Error fetching user profile:', err);
        res.status(500).render('error', { message: '无法加载个人资料' });
    }
});

// 结算页面
app.get('/checkout', authenticateToken, async (req, res) => {
    // 这里可以从购物车数据（可能是存储在客户端cookie或session，或数据库）获取商品信息
    // 简化处理，暂时只渲染页面，实际商品数据需要前端传递或从服务器获取
    try {
        const userResult = await pool.query('SELECT id, username, name, phone, address FROM users WHERE id = $1 AND deleted_at IS NULL', [req.user.id]);
        if (userResult.rows.length === 0) {
            return res.status(404).render('error', { message: '用户未找到' });
        }
        res.render('checkout', { user: userResult.rows[0] });
    } catch (err) {
        console.error('Error fetching user for checkout:', err);
        res.status(500).render('error', { message: '结算页面加载失败' });
    }
});

// 管理员后台单页
app.get('/admin', authenticateToken, authorizeAdmin, (req, res) => {
  res.render('admin', { user: req.user });
});

app.get('/products', authenticateToken, async (req, res) => {
  const categoriesResult = await pool.query(
    `SELECT * FROM categories WHERE status = TRUE AND deleted_at IS NULL ORDER BY sort_order`
  );

  res.render('products', {
    user: req.user,
    categories: categoriesResult.rows
  });
});
  
// ===============================================
// 6. API 路由
// ===============================================

// 用户注册
app.post('/api/register', async (req, res) => {
    const { username, password, name, phone, address } = req.body;
    if (!username || !password) {
        return res.status(400).json({ message: '用户名和密码是必填项' });
    }

    try {
        // 使用 pgcrypto 的 crypt 和 gen_salt 函数
        const result = await pool.query(
            `INSERT INTO users (username, password, name, phone, address) 
             VALUES ($1, crypt($2, gen_salt('bf')), $3, $4, $5) 
             RETURNING id, username, is_admin`,
            [username, password, name || null, phone || null, address || null]
        );
        res.status(201).json({ message: '用户注册成功', user: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') { // PostgreSQL unique_violation code
            return res.status(409).json({ message: '用户名已存在' });
        }
        console.error('注册错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 用户登录
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ message: '请输入用户名和密码' });
    }

    try {
        // 使用 pgcrypto 的 crypt 函数进行密码验证
        const result = await pool.query(
            `SELECT id, username, is_admin, status FROM users WHERE username = $1 AND password = crypt($2, password) AND deleted_at IS NULL`,
            [username, password]
        );

        const user = result.rows[0];

        if (!user) {
            return res.status(401).json({ message: '用户名或密码不正确' });
        }
        if (!user.status) {
            return res.status(403).json({ message: '用户已被禁用' });
        }

        const token = generateToken(user);
        res.cookie('token', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production' });
        res.json({ message: '登录成功', user: { id: user.id, username: user.username, is_admin: user.is_admin } });

    } catch (err) {
        console.error('登录错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 用户登出
app.post('/api/logout', (req, res) => {
    res.clearCookie('token');
    res.json({ message: '登出成功' });
});

// 获取当前用户信息 (供前端判断登录状态和角色)
app.get('/api/user/me', authenticateToken, (req, res) => {
    res.json({ user: req.user });
});

// 更新用户个人资料
app.put('/api/user/profile', authenticateToken, async (req, res) => {
    const { name, phone, address } = req.body;
    try {
        const result = await pool.query(
            `UPDATE users SET name = $1, phone = $2, address = $3, updated_at = NOW() 
             WHERE id = $4 AND deleted_at IS NULL RETURNING id, username, name, phone, address`,
            [name || null, phone || null, address || null, req.user.id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '用户未找到或已被删除' });
        }
        res.json({ message: '个人资料更新成功', user: result.rows[0] });
    } catch (err) {
        console.error('更新个人资料错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 用户商品列表页 (主页)
app.get('/api/products', authenticateToken, async (req, res) => {
    try {
      const { category_id, search } = req.query;

      let baseQuery = `SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.status = TRUE AND p.deleted_at IS NULL`;

      const params = [];

      if (category_id && category_id !== 'all') {
        params.push(category_id);
        baseQuery += ` AND p.category_id = $${params.length}`;
      }

      if (search) {
        params.push(`%${search}%`);
        baseQuery += ` AND p.name ILIKE $${params.length}`;
      }

      baseQuery += ` ORDER BY p.id DESC`;

      const result = await pool.query(baseQuery, params);

      res.json(result.rows);
    } catch (err) {
      console.error('Error fetching products page:', err);
      res.status(500).render('error', { message: '无法加载商品列表' });
    }
});

// ===============================================
// 7. 商品管理 API (管理员权限)
// ===============================================

// 获取所有商品 (包含已删除的，供管理员查看)
app.get('/api/admin/products', authenticateToken, authorizeAdmin, async (req, res) => {
    const { search, category_id, status } = req.query; // 添加搜索和过滤
    let query = `
        SELECT p.*, c.name as category_name
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
        WHERE 1=1
    `;
    const params = [];
    let paramIndex = 1;

    if (search) {
        query += ` AND (p.name ILIKE $${paramIndex} OR p.description ILIKE $${paramIndex})`;
        params.push(`%${search}%`);
        paramIndex++;
    }
    if (category_id) {
        query += ` AND p.category_id = $${paramIndex}`;
        params.push(category_id);
        paramIndex++;
    }
    if (status !== undefined) {
        query += ` AND p.status = $${paramIndex}`;
        params.push(status === 'true'); // 将字符串 'true'/'false' 转换为布尔值
        paramIndex++;
    }

    query += ` ORDER BY p.id DESC`;

    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Admin fetching products error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});


// 获取单个商品 (管理员或普通用户)
app.get('/api/products/:id', authenticateToken, async (req, res) => {
    const { id } = req.params;
    try {
        const query = `
            SELECT p.*, c.name as category_name
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE p.id = $1 AND p.deleted_at IS NULL
            ${req.user.is_admin ? '' : ' AND p.status = TRUE'}
        `;
        const result = await pool.query(query, [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '商品未找到或已被删除/禁用' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error('Fetching single product error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 创建商品
app.post('/api/admin/products', authenticateToken, authorizeAdmin, upload.single('image'), async (req, res) => {
    const { name, description, category_id, buy_price, sell_price, stock, status } = req.body;
    let image_url = req.file ? `/uploads/products/${req.file.filename}` : null;

    if (!name || !buy_price || !sell_price || !stock) {
        return res.status(400).json({ message: '商品名称、买入价、卖出价和库存是必填项' });
    }

    try {
        const result = await pool.query(
            `INSERT INTO products (name, description, image_url, category_id, buy_price, sell_price, stock, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
            [name, description, image_url, category_id || null, parseFloat(buy_price), parseFloat(sell_price), parseInt(stock), status === 'true']
        );
        res.status(201).json({ message: '商品创建成功', product: result.rows[0] });
    } catch (err) {
        console.error('创建商品错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 更新商品
app.put('/api/admin/products/:id', authenticateToken, authorizeAdmin, upload.single('image'), async (req, res) => {
    const { id } = req.params;
    const { name, description, category_id, buy_price, sell_price, stock, status } = req.body;
    let image_url = req.file ? `/uploads/products/${req.file.filename}` : null; // 新上传的图片

    try {
        let query = `UPDATE products SET 
                     name = $1, description = $2, category_id = $3, 
                     buy_price = $4, sell_price = $5, stock = $6, status = $7, 
                     updated_at = NOW() `; // 注意手动更新 updated_at
        const params = [name, description, category_id || null, parseFloat(buy_price), parseFloat(sell_price), parseInt(stock), status === 'true'];
        let paramIndex = 8;

        if (image_url) {
            query += `, image_url = $${paramIndex}`;
            params.push(image_url);
            paramIndex++;
        }

        query += ` WHERE id = $${paramIndex} AND deleted_at IS NULL RETURNING *`;
        params.push(id);

        const result = await pool.query(query, params);

        if (result.rows.length === 0) {
            return res.status(404).json({ message: '商品未找到或已被删除' });
        }
        res.json({ message: '商品更新成功', product: result.rows[0] });
    } catch (err) {
        console.error('更新商品错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 软删除商品 (设置 deleted_at)
app.delete('/api/admin/products/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE products SET deleted_at = NOW(), status = FALSE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '商品未找到或已被删除' });
        }
        res.json({ message: '商品已软删除', product: result.rows[0] });
    } catch (err) {
        console.error('软删除商品错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 恢复商品 (清除 deleted_at)
app.put('/api/admin/products/:id/restore', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE products SET deleted_at = NULL, status = TRUE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NOT NULL RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '商品未找到或未处于删除状态' });
        }
        res.json({ message: '商品已恢复', product: result.rows[0] });
    } catch (err) {
        console.error('恢复商品错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// ===============================================
// 8. 分类管理 API (管理员权限)
// ===============================================

// 获取所有分类 (包含已删除的，供管理员查看)
app.get('/api/admin/categories', authenticateToken, authorizeAdmin, async (req, res) => {
    const { status } = req.query;
    let query = `SELECT * FROM categories WHERE 1=1 `;
    const params = [];
    let paramIndex = 1;

    if (status !== undefined) {
        query += ` AND status = $${paramIndex}`;
        params.push(status === 'true');
        paramIndex++;
    }

    query += ` ORDER BY sort_order, id`;
    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Admin fetching categories error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 创建分类
app.post('/api/admin/categories', authenticateToken, authorizeAdmin, async (req, res) => {
    const { name, sort_order, status } = req.body;
    if (!name) {
        return res.status(400).json({ message: '分类名称是必填项' });
    }
    try {
        const result = await pool.query(
            `INSERT INTO categories (name, sort_order, status) VALUES ($1, $2, $3) RETURNING *`,
            [name, sort_order || 0, status === 'true']
        );
        res.status(201).json({ message: '分类创建成功', category: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ message: '分类名称已存在' });
        }
        console.error('创建分类错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 更新分类
app.put('/api/admin/categories/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    const { name, sort_order, status } = req.body;
    if (!name) {
        return res.status(400).json({ message: '分类名称是必填项' });
    }
    try {
        const result = await pool.query(
            `UPDATE categories SET name = $1, sort_order = $2, status = $3, updated_at = NOW() 
             WHERE id = $4 AND deleted_at IS NULL RETURNING *`,
            [name, sort_order || 0, status === 'true', id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '分类未找到或已被删除' });
        }
        res.json({ message: '分类更新成功', category: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ message: '分类名称已存在' });
        }
        console.error('更新分类错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 软删除分类
app.delete('/api/admin/categories/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE categories SET deleted_at = NOW(), status = FALSE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '分类未找到或已被删除' });
        }
        res.json({ message: '分类已软删除', category: result.rows[0] });
    } catch (err) {
        console.error('软删除分类错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 恢复分类
app.put('/api/admin/categories/:id/restore', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE categories SET deleted_at = NULL, status = TRUE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NOT NULL RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '分类未找到或未处于删除状态' });
        }
        res.json({ message: '分类已恢复', category: result.rows[0] });
    } catch (err) {
        console.error('恢复分类错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});


// ===============================================
// 9. 用户管理 API (管理员权限)
// ===============================================

// 获取所有用户 (包含已删除的，供管理员查看)
app.get('/api/admin/users', authenticateToken, authorizeAdmin, async (req, res) => {
    const { search, status } = req.query;
    let query = `SELECT id, username, name, phone, address, is_admin, status, created_at, deleted_at FROM users WHERE 1=1 `;
    const params = [];
    let paramIndex = 1;

    if (search) {
        query += ` AND (name ILIKE $${paramIndex} OR phone ILIKE $${paramIndex} OR username ILIKE $${paramIndex})`;
        params.push(`%${search}%`);
        paramIndex++;
    }
    if (status !== undefined) {
        query += ` AND status = $${paramIndex}`;
        params.push(status === 'true');
        paramIndex++;
    }

    query += ` ORDER BY created_at DESC`;
    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Admin fetching users error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 更新用户状态或信息 (管理员)
app.put('/api/admin/users/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    const { name, phone, address, is_admin, status } = req.body; // 注意这里允许修改 is_admin 和 status
    try {
        const result = await pool.query(
            `UPDATE users SET name = $1, phone = $2, address = $3, is_admin = $4, status = $5, updated_at = NOW() 
             WHERE id = $6 AND deleted_at IS NULL RETURNING id, username, name, phone, address, is_admin, status`,
            [name || null, phone || null, address || null, is_admin === 'true', status === 'true', id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '用户未找到或已被删除' });
        }
        res.json({ message: '用户资料更新成功', user: result.rows[0] });
    } catch (err) {
        console.error('更新用户错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 软删除用户
app.delete('/api/admin/users/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    // 不允许删除自身管理员账户
    if (req.user.id == id) {
        return res.status(403).json({ message: '无法删除您自己的账户' });
    }
    try {
        const result = await pool.query(
            `UPDATE users SET deleted_at = NOW(), status = FALSE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NULL RETURNING id, username`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '用户未找到或已被删除' });
        }
        res.json({ message: '用户已软删除', user: result.rows[0] });
    } catch (err) {
        console.error('软删除用户错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 恢复用户
app.put('/api/admin/users/:id/restore', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE users SET deleted_at = NULL, status = TRUE, updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id, username`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '用户未找到或未处于删除状态' });
        }
        res.json({ message: '用户已恢复', user: result.rows[0] });
    } catch (err) {
        console.error('恢复用户错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// ===============================================
// 10. 订单管理 API (管理员权限)
// ===============================================

// 获取所有订单 (管理员)
app.get('/api/admin/orders', authenticateToken, authorizeAdmin, async (req, res) => {
    const { search, status, start_date, end_date, user_id } = req.query;
    let query = `
        SELECT o.*, u.username, u.name as user_name, u.phone as user_phone,
               SUM(oi.quantity * oi.price) AS total_items_amount
        FROM orders o
        JOIN users u ON o.user_id = u.id
        LEFT JOIN order_items oi ON o.id = oi.order_id
        WHERE o.deleted_at IS NULL
    `;
    const params = [];
    let paramIndex = 1;

    if (search) {
        query += ` AND (o.order_sn ILIKE $${paramIndex} OR u.username ILIKE $${paramIndex} OR u.name ILIKE $${paramIndex} OR u.phone ILIKE $${paramIndex})`;
        params.push(`%${search}%`);
        paramIndex++;
    }
    if (status) {
        query += ` AND o.order_status = $${paramIndex}`;
        params.push(status);
        paramIndex++;
    }
    if (start_date) {
        query += ` AND o.created_at >= $${paramIndex}`;
        params.push(start_date);
        paramIndex++;
    }
    if (end_date) {
        query += ` AND o.created_at <= $${paramIndex}`;
        params.push(end_date);
        paramIndex++;
    }
    if (user_id) {
        query += ` AND o.user_id = $${paramIndex}`;
        params.push(user_id);
        paramIndex++;
    }

    query += ` GROUP BY o.id, u.id ORDER BY o.created_at DESC`;

    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Admin fetching orders error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 获取单个订单详情 (管理员或用户自己的订单)
app.get('/api/orders/:id', authenticateToken, async (req, res) => {
    const { id } = req.params;
    try {
        let query = `
            SELECT o.*, u.username, u.name as user_name, u.phone as user_phone,
                   oi.product_id, p.name as product_name, p.image_url,
                   oi.quantity, oi.price as item_price
            FROM orders o
            JOIN users u ON o.user_id = u.id
            JOIN order_items oi ON o.id = oi.order_id
            JOIN products p ON oi.product_id = p.id
            WHERE o.id = $1 AND o.deleted_at IS NULL
        `;
        const params = [id];

        if (!req.user.is_admin) {
            query += ` AND o.user_id = $2`; // 普通用户只能看自己的订单
            params.push(req.user.id);
        }

        const result = await pool.query(query, params);

        if (result.rows.length === 0) {
            return res.status(404).json({ message: '订单未找到或您无权查看' });
        }

        // 将扁平化的订单项重组成一个订单对象
        const order = {
            ...result.rows[0],
            items: result.rows.map(row => ({
                product_id: row.product_id,
                product_name: row.product_name,
                image_url: row.image_url,
                quantity: row.quantity,
                item_price: row.item_price
            }))
        };
        // 删除重复的行数据中的订单项信息
        delete order.product_id;
        delete order.product_name;
        delete order.image_url;
        delete order.quantity;
        delete order.item_price;

        res.json(order);

    } catch (err) {
        console.error('Fetching order details error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 更新订单状态 (管理员)
app.put('/api/admin/orders/:id/status', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    const { order_status } = req.body;
    if (!order_status) {
        return res.status(400).json({ message: '订单状态是必填项' });
    }
    // 简单验证订单状态
    const validStatuses = ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
    if (!validStatuses.includes(order_status)) {
        return res.status(400).json({ message: '无效的订单状态' });
    }

    try {
        const result = await pool.query(
            `UPDATE orders SET order_status = $1, updated_at = NOW() 
             WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
            [order_status, id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '订单未找到或已被删除' });
        }
        res.json({ message: '订单状态更新成功', order: result.rows[0] });
    } catch (err) {
        console.error('更新订单状态错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 用户下订单
app.post('/api/orders', authenticateToken, async (req, res) => {
    const { cart_items, shipping_address } = req.body;
    const userId = req.user.id;

    if (!cart_items || cart_items.length === 0 || !shipping_address) {
        return res.status(400).json({ message: '购物车不能为空且需提供收货地址' });
    }

    const client = await pool.connect(); // 使用事务
    try {
        await client.query('BEGIN');

        let totalAmount = 0;
        const productsInfo = {}; // 存储商品信息 {id: {sell_price, stock}}

        // 1. 验证商品库存和价格，并计算总金额
        for (const item of cart_items) {
            const productResult = await client.query(
                `SELECT id, name, sell_price, stock, status FROM products WHERE id = $1 AND deleted_at IS NULL`,
                [item.product_id]
            );
            const product = productResult.rows[0];

            if (!product || !product.status) {
                throw new Error(`商品ID ${item.product_id} 不存在或已下架.`);
            }
            if (product.stock < item.quantity) {
                throw new Error(`商品 "${product.name}" 库存不足. (库存: ${product.stock}, 购买: ${item.quantity})`);
            }
            totalAmount += product.sell_price * item.quantity;
            productsInfo[item.product_id] = {
                sell_price: product.sell_price,
                stock: product.stock
            };
        }

        // 2. 生成订单号
        const order_sn = 'ORD' + Date.now() + Math.floor(Math.random() * 1000);

        // 3. 插入订单主表
        const orderResult = await client.query(
            `INSERT INTO orders (order_sn, user_id, total_amount, shipping_address, order_status, created_at, updated_at)
             VALUES ($1, $2, $3, $4, 'pending', NOW(), NOW()) RETURNING id`,
            [order_sn, userId, totalAmount, shipping_address]
        );
        const orderId = orderResult.rows[0].id;

        // 4. 插入订单项并更新商品库存
        for (const item of cart_items) {
            await client.query(
                `INSERT INTO order_items (order_id, product_id, quantity, price)
                 VALUES ($1, $2, $3, $4)`,
                [orderId, item.product_id, item.quantity, productsInfo[item.product_id].sell_price]
            );
            // 更新库存
            await client.query(
                `UPDATE products SET stock = stock - $1 WHERE id = $2`,
                [item.quantity, item.product_id]
            );
        }

        await client.query('COMMIT');
        res.status(201).json({ message: '订单创建成功', order_id: orderId, order_sn: order_sn });

    } catch (err) {
        await client.query('ROLLBACK'); // 出现错误回滚事务
        console.error('订单创建失败:', err);
        res.status(400).json({ message: `订单创建失败: ${err.message}` });
    } finally {
        client.release();
    }
});

// 软删除订单 (管理员)
app.delete('/api/admin/orders/:id', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        const result = await pool.query(
            `UPDATE orders SET deleted_at = NOW(), order_status = 'cancelled', updated_at = NOW() 
             WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '订单未找到或已被删除' });
        }
        res.json({ message: '订单已软删除 (并设为取消状态)', order: result.rows[0] });
    } catch (err) {
        console.error('软删除订单错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// 恢复订单 (管理员)
app.put('/api/admin/orders/:id/restore', authenticateToken, authorizeAdmin, async (req, res) => {
    const { id } = req.params;
    // 恢复订单时，默认状态可以设回pending或由前端指定
    const { new_status } = req.body;
    try {
        const result = await pool.query(
            `UPDATE orders SET deleted_at = NULL, order_status = $1, updated_at = NOW() 
             WHERE id = $2 AND deleted_at IS NOT NULL RETURNING *`,
            [new_status || 'pending', id] // 默认恢复为pending
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ message: '订单未找到或未处于删除状态' });
        }
        res.json({ message: '订单已恢复', order: result.rows[0] });
    } catch (err) {
        console.error('恢复订单错误:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});

// ===============================================
// 11. 财务统计 API (管理员权限)
// ===============================================

app.get('/api/admin/finance/summary', authenticateToken, authorizeAdmin, async (req, res) => {
    const { startDate, endDate } = req.query; // 可以按日期范围过滤
    let queryTodayOrders = `
        SELECT COUNT(id)::int AS total_orders, 
               COALESCE(SUM(total_amount), 0)::numeric(10,2) AS total_sales,
               COALESCE(SUM(total_amount - (
                   SELECT SUM(oi.quantity * p.buy_price)
                   FROM order_items oi
                   JOIN products p ON oi.product_id = p.id
                   WHERE oi.order_id = o.id
               )), 0)::numeric(10,2) AS total_profit
        FROM orders o
        WHERE created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day' 
        AND deleted_at IS NULL AND order_status IN ('shipped', 'delivered', 'completed')
    `;

    let queryMonthOrders = `
        SELECT COUNT(id)::int AS total_orders, 
               COALESCE(SUM(total_amount), 0)::numeric(10,2) AS total_sales,
               COALESCE(SUM(total_amount - (
                   SELECT SUM(oi.quantity * p.buy_price)
                   FROM order_items oi
                   JOIN products p ON oi.product_id = p.id
                   WHERE oi.order_id = o.id
               )), 0)::numeric(10,2) AS total_profit
        FROM orders o
        WHERE created_at >= DATE_TRUNC('month', CURRENT_DATE) AND created_at < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month' 
        AND deleted_at IS NULL AND order_status IN ('shipped', 'delivered', 'completed')
    `;

    // 假设查询订单列表是为了显示财务统计页面的“最近订单”
    let queryOrdersList = `
        SELECT o.order_sn, u.name AS customer_name, u.phone AS customer_phone, o.shipping_address,
               o.created_at AS purchase_date, o.total_amount
        FROM orders o
        JOIN users u ON o.user_id = u.id
        WHERE o.deleted_at IS NULL
    `;
    const listParams = [];
    let listParamIndex = 1;

    if (startDate) {
        queryOrdersList += ` AND o.created_at >= $${listParamIndex}`;
        listParams.push(startDate);
        listParamIndex++;
    }
    if (endDate) {
        queryOrdersList += ` AND o.created_at <= $${listParamIndex}`;
        listParams.push(endDate);
        listParamIndex++;
    }
    queryOrdersList += ` ORDER BY o.created_at DESC LIMIT 10`; // 只取最近10条

    try {
        const todaySummary = await pool.query(queryTodayOrders);
        const monthSummary = await pool.query(queryMonthOrders);
        const ordersList = await pool.query(queryOrdersList, listParams);

        res.json({
            today: todaySummary.rows[0],
            thisMonth: monthSummary.rows[0],
            recentOrders: ordersList.rows
        });

    } catch (err) {
        console.error('Fetching finance summary error:', err);
        res.status(500).json({ message: '服务器内部错误' });
    }
});


// ===============================================
// 12. 全局错误处理中间件
// ===============================================
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).render('error', { message: '服务器内部发生错误' });
});


// ===============================================
// 13. 启动服务器
// ===============================================
app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
});