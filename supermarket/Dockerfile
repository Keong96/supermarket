# 使用官方 Node.js 18 镜像作为基础镜像
FROM node:18-alpine

# 设置工作目录
WORKDIR /app

# 复制 package.json 和 package-lock.json (如果存在)
# 这样可以利用 Docker 缓存，如果依赖没有变化，则无需重新安装
COPY package*.json ./

# 安装项目依赖
RUN npm install

# 复制应用源代码到工作目录
COPY . .

# 确保 uploads 目录存在并有写入权限
# Docker 容器内的 /app/uploads 目录将用于存储上传的文件
# 这里的 RUN 命令只创建空目录，实际文件会由应用运行期间上传
RUN mkdir -p /app/uploads && chmod -R 777 /app/uploads

# 暴露应用端口
EXPOSE 3000

# 定义容器启动时运行的命令
CMD ["node", "index.js"]