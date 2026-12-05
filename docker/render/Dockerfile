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

FROM backend AS render
RUN apt-get update \
    && apt-get install -y --no-install-recommends nginx supervisor \
    && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default \
    && printf '[www]\nlisten = 127.0.0.1:9000\n' > /usr/local/etc/php-fpm.d/zzz-spine-listen.conf \
    && sed -i 's/^listen = 9000$/listen = 127.0.0.1:9000/; s/^pm = dynamic$/pm = ondemand/; s/^pm.max_children = .*/pm.max_children = 2/' /usr/local/etc/php-fpm.d/www.conf
COPY --from=frontend /build/dist /usr/share/nginx/html
COPY docker/production/nginx.conf /etc/nginx/conf.d/spine.conf
COPY docker/production/fastcgi.conf /etc/nginx/rotation-fastcgi.conf
RUN sed -i 's/fastcgi_pass app:9000;/fastcgi_pass 127.0.0.1:9000;/; s/fastcgi_param REQUEST_SCHEME .*/fastcgi_param REQUEST_SCHEME https;/; s/fastcgi_param HTTPS .*/fastcgi_param HTTPS on;/' /etc/nginx/rotation-fastcgi.conf \
    && sed -i 's@^error_log .*;@error_log /dev/stderr;@; s@access_log /var/log/nginx/access.log;@access_log off;@' /etc/nginx/nginx.conf
COPY docker/render/start.sh /usr/local/bin/spine-render
COPY docker/render/supervisord.conf /etc/spine-supervisord.conf
ENTRYPOINT ["/bin/sh", "/usr/local/bin/spine-render"]
CMD ["web"]
