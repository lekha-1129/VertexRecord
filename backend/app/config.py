from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/vertex_recorder"
    SECRET_KEY: str = "change-me-in-production"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"
    UPLOAD_DIR: str = "uploads"
    MAX_UPLOAD_MB: int = 2048
    LOG_LEVEL: str = "INFO"

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""

    # Google Gemini AI & TTS
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_TTS_MODEL: str = "gemini-2.5-flash-preview-tts"

    # Admin Authentication & Analytics
    ADMIN_SECRET_KEY: str = ""
    ADMIN_TOKEN_EXPIRE_MINUTES: int = 480
    INITIAL_ADMIN_EMAIL: str = ""
    INITIAL_ADMIN_PASSWORD: str = ""
    INITIAL_ADMIN_NAME: str = "Platform Administrator"
    FRONTEND_BASE_URL: str = "http://localhost:5173"
    ACTIVE_USER_WINDOW_MINUTES: int = 15
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_USE_TLS: bool = True

    # AI Image & Video Upscaler
    UPSCALER_STORAGE_BACKEND: str = "local"  # local | supabase | s3
    UPSCALER_SUPABASE_BUCKET: str = "upscaler-media"
    UPSCALER_S3_BUCKET: str = ""
    UPSCALER_S3_ENDPOINT: str = ""
    UPSCALER_S3_REGION: str = "us-east-1"
    UPSCALER_MAX_IMAGE_MB: int = 50
    UPSCALER_MAX_VIDEO_MB: int = 500
    UPSCALER_MAX_VIDEO_DURATION_SEC: int = 600
    UPSCALER_MAX_CONCURRENT_JOBS_PER_USER: int = 2
    UPSCALER_JOB_TIMEOUT_SEC: int = 1800
    UPSCALER_WORKER_MODE: str = "inline"  # inline | celery
    CELERY_BROKER_URL: str = ""
    CELERY_RESULT_BACKEND: str = ""
    FFMPEG_BIN: str = "ffmpeg"
    FFPROBE_BIN: str = "ffprobe"
    REALESRGAN_BIN: str = "realesrgan-ncnn-vulkan"
    VIDEO2X_BIN: str = "video2x"
    UPSCALER_GPU_ENABLED: bool = False

    # Razorpay Payments
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_CURRENCY: str = "INR"

    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")


settings = Settings()
