FROM node:20-alpine
WORKDIR /app
COPY server.js ./
ENV NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=2s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health >/dev/null || exit 1
CMD ["node", "server.js"]
