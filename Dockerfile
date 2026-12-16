FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3456
ENV DB_PATH=/app/data/ktol.sqlite
ENV DEMO_MODE=false

VOLUME ["/app/data"]
EXPOSE 3456

CMD ["npm", "start"]
