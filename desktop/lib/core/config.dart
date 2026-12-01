class RecordingProfile {
  final String name;
  final int width;
  final int height;
  final int fps;
  final String bitrate;

  const RecordingProfile({
    required this.name,
    required this.width,
    required this.height,
    required this.fps,
    required this.bitrate,
  });
}

class AppConfig {
  static const supabaseUrl = String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: '',
  );
  static const supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue: '',
  );
  static const backendUrl = String.fromEnvironment(
    'BACKEND_URL',
    defaultValue: 'http://localhost:8000',
  );

  static const List<RecordingProfile> recordingProfiles = [
    RecordingProfile(name: '720p 30 FPS', width: 1280, height: 720, fps: 30, bitrate: '4M'),
    RecordingProfile(name: '1080p 30 FPS', width: 1920, height: 1080, fps: 30, bitrate: '8M'),
    RecordingProfile(name: '1080p 60 FPS', width: 1920, height: 1080, fps: 60, bitrate: '12M'),
  ];
}
