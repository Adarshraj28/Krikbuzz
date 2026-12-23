FROM node:22-alpine

WORKDIR /app

# Install dependencies and generate the Prisma client
COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

ENV NODE_ENV=production
EXPOSE 4000

# Apply migrations, then start the API + WebSocket server (simulator starts automatically)
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
