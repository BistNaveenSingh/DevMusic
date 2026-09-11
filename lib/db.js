/**
 * MongoDB connection and Playlist model using Mongoose.
 */

const mongoose = require('mongoose');

mongoose.set('bufferTimeoutMS', 5000);

const TrackSchema = new mongoose.Schema({
  title: { type: String, required: true },
  artist: { type: String, default: 'Unknown' },
  url: { type: String, required: true },
  duration: { type: Number, default: 0 },
  thumbnail: { type: String, default: null },
});

const PlaylistSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  tracks: [TrackSchema],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

const QueueStateSchema = new mongoose.Schema({
  guildId: { type: String, required: true, unique: true },
  voiceChannelId: { type: String },
  textChannelId: { type: String },
  tracks: [TrackSchema],
  currentIndex: { type: Number, default: 0 },
  loop: { type: Number, default: 0 },
  shuffle: { type: Boolean, default: false },
  volume: { type: Number, default: 100 },
  updatedAt: { type: Date, default: Date.now },
});

// Compound index so a user cannot have duplicate playlist names
PlaylistSchema.index({ userId: 1, name: 1 }, { unique: true });

const Playlist = mongoose.models.Playlist || mongoose.model('Playlist', PlaylistSchema);
const QueueState = mongoose.models.QueueState || mongoose.model('QueueState', QueueStateSchema);

let isConnected = false;

async function connectDB() {
  if (isConnected) return;
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('⚠️ MONGODB_URI not provided in .env. Playlists will not persist.');
    return;
  }
  try {
    await mongoose.connect(uri, {
      dbName: 'devmusic',
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 10000,
    });
    isConnected = true;
    console.log('✅ Connected to MongoDB');
  } catch (err) {
    console.error('❌ MongoDB connection error:', err.message);
  }
}

/**
 * Save current queue to playlist (creates or replaces)
 */
async function savePlaylist(userId, name, tracks) {
  const formattedTracks = tracks.map(t => ({
    title: t.title,
    artist: t.artist ?? 'Unknown',
    url: t.url,
    duration: t.duration ?? 0,
    thumbnail: t.thumbnail ?? null,
  }));

  const playlist = await Playlist.findOneAndUpdate(
    { userId, name: name.trim() },
    {
      userId,
      name: name.trim(),
      tracks: formattedTracks,
      updatedAt: new Date(),
    },
    { upsert: true, returnDocument: 'after' }
  );
  return playlist;
}

/**
 * Load tracks from playlist
 */
async function loadPlaylist(userId, name) {
  const playlist = await Playlist.findOne({
    userId,
    name: new RegExp(`^${name.trim()}$`, 'i'),
  });
  return playlist ? playlist.tracks : null;
}

/**
 * List all playlist names for a user
 */
async function listPlaylists(userId) {
  const playlists = await Playlist.find({ userId })
    .select('name tracks updatedAt')
    .sort({ updatedAt: -1 })
    .maxTimeMS(5000);
  return playlists;
}

/**
 * Show a user's playlist
 */
async function showPlaylist(userId, name) {
  return await loadPlaylist(userId, name);
}

/**
 * Add a single track to playlist
 */
async function addToPlaylist(userId, name, track) {
  const formatted = {
    title: track.title,
    artist: track.artist ?? 'Unknown',
    url: track.url,
    duration: track.duration ?? 0,
    thumbnail: track.thumbnail ?? null,
  };

  const playlist = await Playlist.findOneAndUpdate(
    { userId, name: name.trim() },
    {
      $push: { tracks: formatted },
      $setOnInsert: { userId, name: name.trim(), createdAt: new Date() },
      $set: { updatedAt: new Date() },
    },
    { upsert: true, returnDocument: 'after' }
  );
  return playlist;
}

/**
 * Delete a user's playlist
 */
async function deletePlaylist(userId, name) {
  const res = await Playlist.deleteOne({
    userId,
    name: new RegExp(`^${name.trim()}$`, 'i'),
  });
  return res.deletedCount > 0;
}

/**
 * Save Queue State
 */
async function saveQueueState(guildId, state) {
  if (!guildId || !state) return null;
  const formattedTracks = (state.tracks || []).map(t => ({
    title: t.title,
    artist: t.artist ?? 'Unknown',
    url: t.url,
    duration: t.duration ?? 0,
    thumbnail: t.thumbnail ?? null,
  }));

  return await QueueState.findOneAndUpdate(
    { guildId },
    {
      guildId,
      voiceChannelId: state.voiceChannelId,
      textChannelId: state.textChannelId,
      tracks: formattedTracks,
      currentIndex: state.currentIndex ?? 0,
      loop: state.loop ?? 0,
      shuffle: state.shuffle ?? false,
      volume: state.volume ?? 100,
      updatedAt: new Date(),
    },
    { upsert: true, returnDocument: 'after' }
  );
}

/**
 * Load Queue State
 */
async function loadQueueState(guildId) {
  return await QueueState.findOne({ guildId });
}

/**
 * Load all Queue States
 */
async function loadAllQueueStates() {
  return await QueueState.find({});
}

/**
 * Delete Queue State
 */
async function deleteQueueState(guildId) {
  const res = await QueueState.deleteOne({ guildId });
  return res.deletedCount > 0;
}

module.exports = {
  connectDB,
  savePlaylist,
  loadPlaylist,
  listPlaylists,
  showPlaylist,
  addToPlaylist,
  deletePlaylist,
  saveQueueState,
  loadQueueState,
  loadAllQueueStates,
  deleteQueueState,
};
