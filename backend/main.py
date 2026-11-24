
from fastapi import FastAPI

app = FastAPI(
    title="AirGuard AI",
    description="AI-Based Air Quality Forecasting and Personalized Pollution Exposure Alert System",
    version="1.0.0"
)

@app.get("/")
def home():
    return {
        "message": "Welcome to AirGuard AI!",
        "status": "Backend is running successfully"
    }

@app.get("/health")
def health_check():
    return {
        "status": "healthy"
    }
