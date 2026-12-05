FROM node:24-bookworm-slim AS frontend
WORKDIR /build
RUN npm install --global pnpm@10.34.3
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
COPY server/musicbrainzProxy.ts ./server/musicbrainzProxy.ts
ENV VITE_CATALOGUE_SEARCH_BASE_URL=/api/v1/catalogue \
    VITE_CATALOGUE_DETAIL_BASE_URL=/api/v1/catalogue \
    VITE_AUTH_ENABLED=true
RUN pnpm typecheck && pnpm build

FROM php:8.4-fpm-bookworm AS backend
RUN apt-get update \
    && apt-get install -y --no-install-recommends git unzip libpq-dev libzip-dev \
    && docker-php-ext-install pdo_pgsql zip opcache pcntl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
WORKDIR /app
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --no-scripts --optimize-autoloader
COPY backend/artisan ./artisan
COPY backend/app ./app
COPY backend/bootstrap ./bootstrap
COPY backend/config ./config
COPY backend/database ./database
COPY backend/public ./public
COPY backend/resources ./resources
COPY backend/routes ./routes
RUN mkdir -p bootstrap/cache storage/app/private storage/app/public \
    storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs \
    && composer dump-autoload --no-dev --optimize --no-interaction \
    && composer check-platform-reqs --no-dev \
    && chown -R www-data:www-data storage bootstrap/cache
COPY docker/production/opcache.ini /usr/local/etc/php/conf.d/zz-rotation-opcache.ini
COPY docker/production/fpm.conf /usr/local/etc/php-fpm.d/zz-rotation.conf
CMD ["php-fpm"]

FROM nginx:stable-alpine AS web
COPY --from=frontend /build/dist /usr/share/nginx/html
COPY docker/production/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/production/fastcgi.conf /etc/nginx/rotation-fastcgi.conf
