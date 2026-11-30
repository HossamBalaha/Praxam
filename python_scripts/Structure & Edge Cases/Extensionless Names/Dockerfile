# Dockerfile — an extensionless image recipe the viewer opens as text.
# Convention: camelCase variables, PascalCase stages.

FROM oven/bun:1-debian AS Base

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

FROM Base AS Release
ENV NODE_ENV=production
EXPOSE 3000
CMD ["bun", "run", "start"]
