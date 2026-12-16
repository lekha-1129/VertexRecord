import 'dart:io';
import 'package:supabase_flutter/supabase_flutter.dart';

class StorageService {
  final SupabaseClient _client = Supabase.instance.client;
  static const String bucket = 'recordings';

  /// Upload a local recording to the user's private folder in Supabase Storage.
  Future<String> uploadRecording({
    required String userId,
    required String recordingId,
    required File file,
  }) async {
    final ext = file.path.split('.').last;
    final storagePath = '$userId/$recordingId.$ext';

    await _client.storage.from(bucket).upload(
          storagePath,
          file,
          fileOptions: const FileOptions(upsert: true),
        );
    return storagePath;
  }

  /// Download a backed-up recording to a local destination path.
  Future<File> downloadRecording({
    required String storagePath,
    required String destinationPath,
  }) async {
    final bytes = await _client.storage.from(bucket).download(storagePath);
    final outFile = File(destinationPath);
    await outFile.writeAsBytes(bytes, flush: true);
    return outFile;
  }
}
