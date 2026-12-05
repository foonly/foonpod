package config

import (
	"os"
	"strconv"
	"time"
)

type Config struct {
	Addr              string
	DBPath            string
	PollInterval      time.Duration
	AllowRegistration bool
	StaticDir         string
	CORSOrigins       string
	AdminUser         string
	AdminPassword     string

	// Ad detection (Gemini native audio OR OpenAI-compatible Cloud STT + LLM)
	GeminiAPIURL      string
	GeminiAPIKey      string
	GeminiModel       string
	STTAPIURL         string
	STTAPIKey         string
	STTModel          string
	LLMAPIURL         string
	LLMAPIKey         string
	LLMModel          string
	AdDetectAutoQueue bool
	AdDetectAutoNew   bool
}

func Load() Config {
	cfg := Config{
		Addr:              envOr("FOONPOD_ADDR", ":8080"),
		DBPath:            envOr("FOONPOD_DB_PATH", "./foonpod.db"),
		PollInterval:      30 * time.Minute,
		AllowRegistration: envBool("FOONPOD_ALLOW_REGISTRATION", false),
		StaticDir:         os.Getenv("FOONPOD_STATIC_DIR"),
		CORSOrigins:       envOr("FOONPOD_CORS_ORIGINS", "*"),
		AdminUser:         os.Getenv("FOONPOD_ADMIN_USER"),
		AdminPassword:     os.Getenv("FOONPOD_ADMIN_PASSWORD"),
		GeminiAPIURL:      envOr("FOONPOD_GEMINI_API_URL", "https://generativelanguage.googleapis.com"),
		GeminiAPIKey:      os.Getenv("FOONPOD_GEMINI_API_KEY"),
		GeminiModel:       envOr("FOONPOD_GEMINI_MODEL", "gemini-2.5-flash"),
		STTAPIURL:         envOr("FOONPOD_STT_API_URL", "https://api.groq.com/openai/v1/audio/transcriptions"),
		STTAPIKey:         os.Getenv("FOONPOD_STT_API_KEY"),
		STTModel:          envOr("FOONPOD_STT_MODEL", "whisper-large-v3-turbo"),
		LLMAPIURL:         envOr("FOONPOD_LLM_API_URL", "https://api.groq.com/openai/v1/chat/completions"),
		LLMAPIKey:         envOr("FOONPOD_LLM_API_KEY", os.Getenv("FOONPOD_STT_API_KEY")),
		LLMModel:          envOr("FOONPOD_LLM_MODEL", "openai/gpt-oss-120b"),
		AdDetectAutoQueue: envBool("FOONPOD_AD_DETECT_AUTO_QUEUE", true),
		AdDetectAutoNew:   envBool("FOONPOD_AD_DETECT_AUTO_NEW", false),
	}

	if v := os.Getenv("FOONPOD_POLL_INTERVAL"); v != "" {
		if d, err := time.ParseDuration(v); err == nil && d > 0 {
			cfg.PollInterval = d
		}
	}

	return cfg
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}
