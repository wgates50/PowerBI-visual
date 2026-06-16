FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

ENV PORT=3001
# Persist comments outside the container by mounting a volume at /app/data.
ENV DATA_FILE=/app/data/comments.json
EXPOSE 3001

CMD ["node", "server.js"]
