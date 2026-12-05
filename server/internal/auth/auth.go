package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"github.com/foonpod/foonpod/server/internal/db"
)

type Service struct {
	Store             *db.Store
	AllowRegistration bool
}

func HashPassword(password string) (string, error) {
	b, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(b), err
}

func VerifyPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

func GenerateToken() (raw string, hash string, err error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	raw = "fp_" + base64.RawURLEncoding.EncodeToString(buf)
	return raw, HashToken(raw), nil
}

func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *Service) BootstrapAdmin(ctx context.Context, username, password string) error {
	if strings.TrimSpace(username) == "" || password == "" {
		return nil
	}
	count, err := s.Store.CountUsers(ctx)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	_, err = s.Store.CreateUser(ctx, username, hash)
	return err
}

func (s *Service) Register(ctx context.Context, username, password, deviceName, platform string) (db.User, db.Device, string, error) {
	username = strings.TrimSpace(username)
	if len(username) < 2 || len(password) < 6 {
		return db.User{}, db.Device{}, "", errors.New("username must be >= 2 chars and password >= 6 chars")
	}

	count, err := s.Store.CountUsers(ctx)
	if err != nil {
		return db.User{}, db.Device{}, "", err
	}
	if count > 0 && !s.AllowRegistration {
		return db.User{}, db.Device{}, "", errors.New("registration is disabled")
	}

	hash, err := HashPassword(password)
	if err != nil {
		return db.User{}, db.Device{}, "", err
	}
	user, err := s.Store.CreateUser(ctx, username, hash)
	if err != nil {
		return db.User{}, db.Device{}, "", fmt.Errorf("create user: %w", err)
	}

	dev, token, err := s.issueDeviceToken(ctx, user.ID, deviceName, platform)
	return user, dev, token, err
}

func (s *Service) Login(ctx context.Context, username, password, deviceName, platform string) (db.User, db.Device, string, error) {
	user, err := s.Store.GetUserByUsername(ctx, username)
	if err != nil {
		return db.User{}, db.Device{}, "", errors.New("invalid credentials")
	}
	if !VerifyPassword(user.PasswordHash, password) {
		return db.User{}, db.Device{}, "", errors.New("invalid credentials")
	}
	dev, token, err := s.issueDeviceToken(ctx, user.ID, deviceName, platform)
	return user, dev, token, err
}

func (s *Service) issueDeviceToken(ctx context.Context, userID, deviceName, platform string) (db.Device, string, error) {
	if strings.TrimSpace(deviceName) == "" {
		deviceName = "Unknown Device"
	}
	if platform == "" {
		platform = "web"
	}
	raw, hash, err := GenerateToken()
	if err != nil {
		return db.Device{}, "", err
	}
	dev, err := s.Store.CreateDevice(ctx, userID, deviceName, platform, hash)
	if err != nil {
		return db.Device{}, "", err
	}
	return dev, raw, nil
}
