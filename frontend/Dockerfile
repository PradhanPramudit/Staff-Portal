# Stage 1: Build the React application
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency files first (leverages Docker cache)
COPY package*.json ./
RUN npm ci

# Copy source code and build production assets
COPY . .
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# Stage 2: Serve with lightweight Nginx
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy built assets from builder stage to Nginx HTML directory
COPY --from=builder /app/dist /usr/share/nginx/html

# Expose port 8080 inside the container
EXPOSE 8080

# Start Nginx in the foreground
CMD ["nginx", "-g", "daemon off;"]
