# Stage 1: Build the PWA
FROM node:20-alpine AS builder
WORKDIR /app
# We copy the entire project into the builder
COPY . .
# Enter the webapp directory to build
WORKDIR /app/webapp
RUN apk add --no-cache git && git config --global --add safe.directory *
RUN npm ci
RUN npm run build

# Stage 2: Serve via Hardened Nginx
FROM nginx:alpine
# Remove default nginx config
RUN rm /etc/nginx/conf.d/default.conf
# Copy custom hardened config
COPY docker-compose/nginx.conf /etc/nginx/conf.d/
# Copy compiled webapp
COPY --from=builder /app/webapp/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
