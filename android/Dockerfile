FROM eclipse-temurin:17-jdk AS builder

ENV ANDROID_HOME=/opt/android-sdk \
    GRADLE_VERSION=8.11.1 \
    CMDLINE_TOOLS_URL=https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
ENV PATH="${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:/opt/gradle/gradle-${GRADLE_VERSION}/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends curl unzip && rm -rf /var/lib/apt/lists/*

# Install Gradle
RUN mkdir -p /opt/gradle && \
    curl -fsSL "https://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip" -o /tmp/gradle.zip && \
    unzip -q /tmp/gradle.zip -d /opt/gradle && \
    rm /tmp/gradle.zip

# Install Android SDK command-line tools, platform 35, and build-tools 35.0.0
RUN mkdir -p "${ANDROID_HOME}/cmdline-tools" && \
    curl -fsSL "${CMDLINE_TOOLS_URL}" -o /tmp/cmdline-tools.zip && \
    unzip -q /tmp/cmdline-tools.zip -d "${ANDROID_HOME}/cmdline-tools" && \
    mv "${ANDROID_HOME}/cmdline-tools/cmdline-tools" "${ANDROID_HOME}/cmdline-tools/latest" && \
    rm /tmp/cmdline-tools.zip && \
    yes | sdkmanager --licenses >/dev/null && \
    sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"

# Create a persistent debug keystore in a cached layer so rebuilds keep the same signature
RUN mkdir -p /root/.android && \
    keytool -genkeypair -v \
      -keystore /root/.android/debug.keystore \
      -storepass android \
      -alias androiddebugkey \
      -keypass android \
      -keyalg RSA \
      -keysize 2048 \
      -validity 10000 \
      -dname "CN=Foonpod Debug,O=Foonpod,C=US"

WORKDIR /src
COPY . .

ARG FOONPOD_VERSION=0.1.0
RUN gradle testDebugUnitTest assembleDebug -PfoonpodVersion="${FOONPOD_VERSION}" --no-daemon

FROM scratch AS export
COPY --from=builder /src/app/build/outputs/apk/debug/app-debug.apk /foonpod-debug.apk
