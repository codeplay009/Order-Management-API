FROM node:22-alpine

WORKDIR /app

# Install production dependencies first for better layer caching
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy application source, migrations, and seed scripts
COPY --chown=node:node src ./src

USER node

EXPOSE 3000

CMD ["npm", "start"]
