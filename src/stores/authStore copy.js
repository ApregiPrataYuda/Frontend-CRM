import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { authService }        from '@/services/authServices'
import { useSidebarStore }    from '@/stores/sidebarStore'
import { usePermissionStore } from '@/stores/PermissionStore'
import { initEcho, disconnectEcho } from '@/services/echo'
import router from '@/router'

export const useAuthStore = defineStore('auth', () => {

  // =========================================
  // STATE
  // =========================================
  const user     = ref(JSON.parse(localStorage.getItem('user')) || null)
  const token    = ref(localStorage.getItem('token') || null)
  const redirectUrl    = ref(null)
  const loading        = ref(false)
  const error          = ref(null)
  const successMessage = ref(null)

  // =========================================
  // COMPUTED
  // =========================================
  const isLoggedIn = computed(() => !!token.value)
  const userName   = computed(() => user.value?.fullname || '')
  const roleId     = computed(() => user.value?.role_id || null)
  const isAdmin    = computed(() => roleId.value === 1)
  const isSales    = computed(() => roleId.value === 2)
  const isManager  = computed(() => roleId.value === 3)

  // =========================================
  // FETCH ME
  // =========================================
  async function fetchMe() {
    try {
      const data = await authService.me()
      const u    = data.user

      const normalizedUser = {
        id:       u.id || u.id_user,
        role_id:  u.role_id,
        username: u.username,
        fullname: u.fullname,
        ...u
      }

      user.value = normalizedUser
      localStorage.setItem('user', JSON.stringify(normalizedUser))

    } catch (err) {
      console.error(err)
      throw err
    }
  }

  // =========================================
  // LOGIN
  // =========================================
  async function login(credentials) {
    loading.value = true
    error.value   = null

    try {
      const data = await authService.login(credentials)

      token.value       = data.access_token
      redirectUrl.value = '/app' + data.redirect_url
      localStorage.setItem('token', data.access_token)

      await fetchMe()

      // Login → selalu fetch sidebar & permission baru
      const sidebarStore    = useSidebarStore()
      const permissionStore = usePermissionStore()

      await Promise.all([
        sidebarStore.fetchMenus(user.value.role_id, user.value.id),
        permissionStore.fetchPermissions(user.value.id),
      ])

      // ── Notifikasi real-time (lonceng): connect Echo/Reverb & dengerin
      // channel private notifications.{id_user} milik user yang baru
      // login. Dipanggil di sini (bukan cuma hydrate()) supaya notifikasi
      // langsung nyala tanpa perlu refresh dulu setelah login.
      //
      // Sengaja dibungkus try/catch SENDIRI (terpisah dari try/catch
      // login di luar) -- kalau Reverb belum jalan / env VITE_REVERB_*
      // belum diisi / server WebSocket down, itu TIDAK BOLEH bikin
      // seluruh proses login dianggap gagal. Notifikasi real-time
      // sifatnya progressive enhancement, bukan syarat login. ──
      try {
        initEcho(user.value.id_user)
      } catch (echoErr) {
        console.warn('Gagal connect notifikasi real-time (Echo/Reverb):', echoErr)
      }

      return data

    } catch (err) {
      error.value = err.response?.data?.message || 'Login gagal'
      throw err
    } finally {
      loading.value = false
    }
  }

  // =========================================
  // LOGOUT
  // =========================================
  async function logout() {
    try {
      await authService.logout()
    } catch (err) {
      console.error(err)
    } finally {
      const sidebarStore    = useSidebarStore()
      const permissionStore = usePermissionStore()

      sidebarStore.clearMenus()
      permissionStore.clearPermissions()

      // ── Putus koneksi Echo/Reverb supaya tidak nyisa listen ke channel
      // notifikasi user yang barusan logout. Dibungkus try/catch supaya
      // gagal disconnect tidak sampai menggagalkan proses clear
      // token/user & redirect ke /login di bawah. ──
      try {
        disconnectEcho()
      } catch (echoErr) {
        console.warn('Gagal disconnect Echo/Reverb:', echoErr)
      }

      token.value       = null
      user.value        = null
      redirectUrl.value = null

      localStorage.removeItem('token')
      localStorage.removeItem('user')

      router.push('/login')
    }
  }

  // =========================================
  // HYDRATE — dipanggil saat refresh halaman
  // =========================================
  async function hydrate() {
    if (!token.value) return

    try {
      await fetchMe()

      // Skip fetchMenus jika sidebar sudah ada di cache
      const sidebarStore    = useSidebarStore()
      const permissionStore = usePermissionStore()

      await Promise.all([
        // Sidebar — skip jika cache masih ada
        sidebarStore.sections.length
          ? Promise.resolve()
          : sidebarStore.fetchMenus(user.value.role_id, user.value.id),

        // Permission — skip jika cache masih ada
        Object.keys(permissionStore.permissions).length
          ? Promise.resolve()
          : permissionStore.fetchPermissions(user.value.id),
      ])

      // ── Halaman di-refresh (F5) tapi token JWT masih valid -- Echo
      // belum tentu masih connect (instance-nya hidup di memory, hilang
      // begitu halaman reload), jadi connect ulang di sini juga.
      // Dibungkus try/catch sendiri -- gagal connect Echo tidak boleh
      // ikut memicu logout() di catch bawah (itu buat fetchMe/menu/
      // permission yang beneran gagal). ──
      try {
        initEcho(user.value.id_user)
      } catch (echoErr) {
        console.warn('Gagal connect notifikasi real-time (Echo/Reverb):', echoErr)
      }

    } catch (err) {
      await logout()
    }
  }

  // =========================================
  // FORGOT PASSWORD
  // =========================================
  async function forgotPassword(payload) {
    loading.value        = true
    error.value          = null
    successMessage.value = null

    try {
      const response       = await authService.forgotPassword(payload)
      successMessage.value = response.message
      return response
    } catch (err) {
      error.value = err.response?.data?.message || 'Gagal kirim email reset password'
      throw err
    } finally {
      loading.value = false
    }
  }

  // =========================================
  // RESET PASSWORD
  // =========================================
  async function resetPassword(payload) {
    loading.value        = true
    error.value          = null
    successMessage.value = null

    try {
      const response       = await authService.resetPassword(payload)
      successMessage.value = response.message
      return response
    } catch (err) {
      error.value = err.response?.data?.message || 'Gagal reset password'
      throw err
    } finally {
      loading.value = false
    }
  }

  // =========================================
  // RETURN
  // =========================================
  return {
    // State
    user, token, redirectUrl,
    loading, error, successMessage,

    // Computed
    isLoggedIn, userName, roleId,
    isAdmin, isSales, isManager,

    // Actions
    login, logout, fetchMe, hydrate,
    forgotPassword, resetPassword,
  }
})