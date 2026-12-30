FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 TRINETRA_DATA_DIR=/data
WORKDIR /srv/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=web /web/dist /srv/web/dist
RUN useradd --create-home trinetra && mkdir /data && chown trinetra /data
USER trinetra
VOLUME /data
EXPOSE 8000
# Downloads the models on first start, then serves everything from one process.
CMD ["sh", "-c", "python -m app.vision.models && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
