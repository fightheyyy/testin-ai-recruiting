FROM node:22-slim

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV PORT=3456
EXPOSE 3456

CMD ["npm", "start"]
