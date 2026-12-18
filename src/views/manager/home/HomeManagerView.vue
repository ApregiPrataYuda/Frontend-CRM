<script setup>
/**
 * Home Manager (web) -- sementara hanya Welcome + Quick Menu.
 * Kartu ringkasan, Performa Sales, Kunjungan Hari Ini, Follow Up Terlambat, Sales Tidak Aktif
 * disembunyikan dulu (dashboard tidak di-fetch). Versi lama ada di riwayat git.
 */
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'
import { useSidebarStore } from '@/stores/sidebarStore'

const authStore    = useAuthStore()
const sidebarStore = useSidebarStore()

// ── USER ──
const fullNameUser = computed(() => authStore.user?.fullname || 'User')
const currentMonth = new Date().toLocaleString('id-ID', { month: 'long', year: 'numeric' })

// ── QUICK MENU ──
// Data dari useSidebarStore (sama dengan Sidebar.vue) supaya ikut hak akses user yang login.
// Item group (punya children) di-flatten jadi child-nya, karena tile harus bisa langsung diklik.
const quickMenuItems = computed(() => {
  const flatten = (items = []) =>
    items.flatMap((item) => (item.children?.length ? flatten(item.children) : [item]))

  return sidebarStore.sections.flatMap((section) => flatten(section.items))
})

onMounted(async () => {
  if (!authStore.user) await authStore.fetchProfile()

  if (!sidebarStore.sections.length) {
    sidebarStore.fetchMenus(authStore.user?.role_id, authStore.user?.id_user)
  }
})
</script>

<template>
  <div class="dm-page">

    <!-- ── HEADER (welcome) ── -->
    <div class="dm-header">
      <div>
        <h1 class="dm-title">Selamat Datang, {{ fullNameUser }} 👋</h1>
        <p class="dm-subtitle">Pantau performa tim & aktivitas bisnis — {{ currentMonth }}</p>
      </div>
    </div>

    <!-- ── QUICK MENU ── -->
    <div v-if="quickMenuItems.length" class="quick-menu-card">
      <div class="quick-menu-title">Quick Menu</div>
      <div class="quick-menu-grid">
        <RouterLink
          v-for="item in quickMenuItems"
          :key="item.id_submenu"
          :to="item.to"
          class="quick-menu-item"
        >
          <span class="quick-menu-icon">
            <font-awesome-icon :icon="['fas', item.icon]" />
          </span>
          <span class="quick-menu-label">{{ item.label }}</span>
        </RouterLink>
      </div>
    </div>

  </div>
</template>

<style scoped>
/* ── BASE ── */
.dm-page {
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding-bottom: 40px;
}

/* ── QUICK MENU ── */
.quick-menu-card {
  background: var(--bg-card);
  border: 1px solid var(--border-main);
  border-radius: 16px;
  padding: 18px 16px;
}
.quick-menu-title {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 14px;
}
.quick-menu-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
  gap: 16px 8px;
}
.quick-menu-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-decoration: none;
  color: inherit;
}
.quick-menu-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: rgba(99,102,241,0.1);
  color: #6366f1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.05rem;
  flex-shrink: 0;
  transition: transform 0.15s ease, background 0.15s ease;
}
.quick-menu-item:hover .quick-menu-icon {
  background: rgba(99,102,241,0.2);
  transform: translateY(-2px);
}
.quick-menu-label {
  font-size: 0.68rem;
  font-weight: 500;
  color: var(--text-primary);
  text-align: center;
  line-height: 1.25;
}

/* ── HEADER ── */
.dm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.dm-title {
  font-size: 1.75rem;
  font-weight: 700;
  color: var(--text-primary);
}

.dm-subtitle {
  margin-top: 6px;
  font-size: 0.9rem;
  color: var(--text-muted);
}
</style>