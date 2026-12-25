FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./
COPY services ./services
COPY public ./public

RUN mkdir -p /app/data

EXPOSE 9000

ENV PORT=9000
ENV NODE_ENV=production

CMD ["node", "server.js"]
