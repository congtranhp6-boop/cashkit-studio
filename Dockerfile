FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3456
ENV DB_PATH=/app/data/ktol.sqlite
ENV DEMO_MODE=false

EXPOSE 3456

CMD ["npm", "start"]
