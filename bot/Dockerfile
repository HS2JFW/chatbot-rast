FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache docker-cli git

COPY package*.json ./
RUN npm install

# Install line-bot-mcp-server globally so it's readily available to run as a child process
RUN npm install -g @line/line-bot-mcp-server

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
