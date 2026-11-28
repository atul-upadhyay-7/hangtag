FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /app/data && chown -R node:node /app
ENV PORT=3000 TZ=Asia/Kolkata NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1
CMD ["node", "server.js"]
