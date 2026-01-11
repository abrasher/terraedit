use std::collections::{HashMap, VecDeque};
use tokio::sync::RwLock;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TileCacheKey {
    pub project_id: String,
    pub edit_version: u64,
    pub z: u32,
    pub x: u32,
    pub y: u32,
}

pub struct TileCacheEntry {
    pub data: Vec<u8>,
    pub size_bytes: usize,
    pub last_accessed: u64,
}

pub struct TileCache {
    entries: RwLock<HashMap<TileCacheKey, TileCacheEntry>>,
    lru_queue: RwLock<VecDeque<TileCacheKey>>,
    current_size: RwLock<usize>,
    max_size_bytes: usize,
    access_counter: RwLock<u64>,
}

impl Default for TileCache {
    fn default() -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
            lru_queue: RwLock::new(VecDeque::new()),
            current_size: RwLock::new(0),
            max_size_bytes: 500 * 1024 * 1024,
            access_counter: RwLock::new(0),
        }
    }
}

impl TileCache {
    pub fn new(max_size_bytes: usize) -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
            lru_queue: RwLock::new(VecDeque::new()),
            current_size: RwLock::new(0),
            max_size_bytes,
            access_counter: RwLock::new(0),
        }
    }

    pub async fn get(&self, key: &TileCacheKey) -> Option<Vec<u8>> {
        let mut entries = self.entries.write().await;
        let mut lru_queue = self.lru_queue.write().await;
        let mut counter = self.access_counter.write().await;

        if let Some(entry) = entries.get_mut(key) {
            entry.last_accessed = *counter;
            *counter += 1;

            lru_queue.retain(|k| k != key);
            lru_queue.push_back(key.clone());

            Some(entry.data.clone())
        } else {
            None
        }
    }

    pub async fn insert(&self, key: TileCacheKey, data: Vec<u8>) {
        let size_bytes = data.len();
        let mut entries = self.entries.write().await;
        let mut lru_queue = self.lru_queue.write().await;
        let mut current_size = self.current_size.write().await;
        let mut counter = self.access_counter.write().await;

        if let Some(existing) = entries.get(&key) {
            *current_size -= existing.size_bytes;
            lru_queue.retain(|k| k != &key);
        }

        entries.insert(
            key.clone(),
            TileCacheEntry {
                data: data.clone(),
                size_bytes,
                last_accessed: *counter,
            },
        );
        *counter += 1;

        lru_queue.push_back(key.clone());
        *current_size += size_bytes;

        self.evict_if_needed(&mut entries, &mut lru_queue, &mut current_size)
            .await;
    }

    async fn evict_if_needed(
        &self,
        entries: &mut HashMap<TileCacheKey, TileCacheEntry>,
        lru_queue: &mut VecDeque<TileCacheKey>,
        current_size: &mut usize,
    ) {
        while *current_size > self.max_size_bytes {
            if let Some(key) = lru_queue.pop_front() {
                if let Some(entry) = entries.remove(&key) {
                    *current_size -= entry.size_bytes;
                }
            } else {
                break;
            }
        }
    }

    pub async fn clear(&self) {
        let mut entries = self.entries.write().await;
        let mut lru_queue = self.lru_queue.write().await;
        let mut current_size = self.current_size.write().await;

        entries.clear();
        lru_queue.clear();
        *current_size = 0;
    }

    pub async fn clear_project(&self, project_id: &str) {
        let mut entries = self.entries.write().await;
        let mut lru_queue = self.lru_queue.write().await;
        let mut current_size = self.current_size.write().await;

        let mut keys_to_remove = Vec::new();
        for key in entries.keys() {
            if key.project_id == project_id {
                keys_to_remove.push(key.clone());
            }
        }

        for key in &keys_to_remove {
            if let Some(entry) = entries.remove(key) {
                *current_size -= entry.size_bytes;
            }
        }

        lru_queue.retain(|k| k.project_id != project_id);
    }

    pub async fn clear_version(&self, project_id: &str, edit_version: u64) {
        let mut entries = self.entries.write().await;
        let mut lru_queue = self.lru_queue.write().await;
        let mut current_size = self.current_size.write().await;

        let mut keys_to_remove = Vec::new();
        for key in entries.keys() {
            if key.project_id == project_id && key.edit_version == edit_version {
                keys_to_remove.push(key.clone());
            }
        }

        for key in &keys_to_remove {
            if let Some(entry) = entries.remove(key) {
                *current_size -= entry.size_bytes;
            }
        }

        lru_queue.retain(|k| !(k.project_id == project_id && k.edit_version == edit_version));
    }

    pub async fn stats(&self) -> CacheStats {
        let entries = self.entries.read().await;
        let current_size = self.current_size.read().await;

        CacheStats {
            entry_count: entries.len(),
            size_bytes: *current_size,
            max_size_bytes: self.max_size_bytes,
        }
    }
}

#[derive(Debug, Clone)]
pub struct CacheStats {
    pub entry_count: usize,
    pub size_bytes: usize,
    pub max_size_bytes: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEFAULT_MAX_SIZE: usize = 1024 * 1024;

    #[tokio::test]
    async fn test_cache_insert_and_get() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let data = vec![1, 2, 3, 4];
        cache.insert(key.clone(), data.clone()).await;

        let retrieved = cache.get(&key).await;
        assert_eq!(retrieved, Some(data));
    }

    #[tokio::test]
    async fn test_cache_miss() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let retrieved = cache.get(&key).await;
        assert_eq!(retrieved, None);
    }

    #[tokio::test]
    async fn test_cache_update_replaces_existing() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let data1 = vec![1, 2, 3, 4];
        cache.insert(key.clone(), data1).await;

        let data2 = vec![5, 6, 7, 8];
        cache.insert(key.clone(), data2.clone()).await;

        let retrieved = cache.get(&key).await;
        assert_eq!(retrieved, Some(data2));

        let stats = cache.stats().await;
        assert_eq!(stats.entry_count, 1);
    }

    #[tokio::test]
    async fn test_cache_eviction_on_size_limit() {
        let cache = TileCache::new(20);

        let key1 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let key2 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 1,
            y: 0,
        };

        let key3 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 2,
            y: 0,
        };

        let data = vec![1, 2, 3, 4, 5];
        cache.insert(key1, data.clone()).await;

        let stats = cache.stats().await;
        assert_eq!(stats.entry_count, 1);
        assert_eq!(stats.size_bytes, 5);

        cache.insert(key2, data.clone()).await;

        let stats = cache.stats().await;
        assert_eq!(stats.entry_count, 2);
        assert_eq!(stats.size_bytes, 10);

        cache.insert(key3, data).await;

        let stats = cache.stats().await;
        assert_eq!(stats.entry_count, 3);
        assert_eq!(stats.size_bytes, 15);
    }

    #[tokio::test]
    async fn test_lru_eviction_order() {
        let cache = TileCache::new(20);

        let key1 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let key2 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 1,
            y: 0,
        };

        let key3 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 2,
            y: 0,
        };

        let data = vec![1, 2, 3, 4];
        cache.insert(key1.clone(), data.clone()).await;
        cache.insert(key2.clone(), data.clone()).await;

        cache.get(&key1).await;

        cache.insert(key3, data).await;

        let stats = cache.stats().await;
        assert!(stats.size_bytes <= 20);
    }

    #[tokio::test]
    async fn test_clear_project() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key1 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let key2 = TileCacheKey {
            project_id: "proj2".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let data = vec![1, 2, 3, 4];
        cache.insert(key1.clone(), data.clone()).await;
        cache.insert(key2.clone(), data).await;

        cache.clear_project("proj1").await;

        assert!(cache.get(&key1).await.is_none());
        assert!(cache.get(&key2).await.is_some());
    }

    #[tokio::test]
    async fn test_clear_version() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key1 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let key2 = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 2,
            z: 0,
            x: 0,
            y: 0,
        };

        let data = vec![1, 2, 3, 4];
        cache.insert(key1.clone(), data.clone()).await;
        cache.insert(key2.clone(), data).await;

        cache.clear_version("proj1", 1).await;

        assert!(cache.get(&key1).await.is_none());
        assert!(cache.get(&key2).await.is_some());
    }

    #[tokio::test]
    async fn test_stats() {
        let cache = TileCache::new(DEFAULT_MAX_SIZE);

        let key = TileCacheKey {
            project_id: "proj1".to_string(),
            edit_version: 1,
            z: 0,
            x: 0,
            y: 0,
        };

        let data = vec![1, 2, 3, 4];
        cache.insert(key.clone(), data).await;

        let stats = cache.stats().await;
        assert_eq!(stats.entry_count, 1);
        assert_eq!(stats.size_bytes, 4);
        assert_eq!(stats.max_size_bytes, DEFAULT_MAX_SIZE);
    }
}
