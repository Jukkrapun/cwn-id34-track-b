FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.115.12 uvicorn==0.34.2
COPY server.py .
USER 65534
ENV PORT=8001
CMD ["python", "server.py"]
