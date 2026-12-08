FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5
WORKDIR /opt/proof
COPY package*.json ./
RUN npm ci --omit=dev
COPY *.mjs ./
COPY --from=demo-catalog catalog.json catalog.mjs /opt/demos/sublimate/implementations/
USER pwuser
CMD ["node", "run.mjs"]
