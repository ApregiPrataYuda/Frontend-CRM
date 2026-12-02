<script setup>
/**
 * Halaman WAJIB GANTI PASSWORD (akun baru / password direset admin).
 * Sama seperti di Android: selama must_change_password = true, semua halaman lain dikunci
 * (router guard) dan API lain dijawab 403 PASSWORD_CHANGE_REQUIRED oleh backend.
 * Endpoint: PUT /update-password { old_password, password, password_confirmation }.
 */
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'

import { useTheme } from '@/composables/useTheme'
import { useAuthStore } from '@/stores/authStore'

const router = useRouter()
const { isDark } = useTheme()
const authStore = useAuthStore()
const { loading, user } = storeToRefs(authStore)

const form = ref({
  old_password: '',
  password: '',
  password_confirmation: ''
})

const errors = ref({
  old_password: '',
  password: '',
  password_confirmation: '',
  general: ''
})

const show = ref({ old: false, new: false, confirm: false })
const success = ref(false)

const themeClass = computed(() => (isDark.value ? 'dark-theme' : 'light-theme'))
const displayName = computed(() => user.value?.fullname || user.value?.username || '')

function validate() {
  errors.value = { old_password: '', password: '', password_confirmation: '', general: '' }

  if (!form.value.old_password) {
    errors.value.old_password = 'Password lama / sementara wajib diisi'
    return false
  }
  if (!form.value.password || form.value.password.length < 6) {
    errors.value.password = 'Password baru minimal 6 karakter'
    return false
  }
  if (form.value.password === form.value.old_password) {
    errors.value.password = 'Password baru tidak boleh sama dengan password lama'
    return false
  }
  if (form.value.password !== form.value.password_confirmation) {
    errors.value.password_confirmation = 'Konfirmasi password tidak cocok'
    return false
  }
  return true
}

async function handleSubmit() {
  if (!validate()) return

  try {
    const target = await authStore.completePasswordChange({ ...form.value })
    success.value = true
    setTimeout(() => router.replace(target), 1500)
  } catch (err) {
    const errs = err.response?.data?.errors || {}
    if (errs.old_password) {
      errors.value.old_password = 'Password lama tidak sesuai'
    } else if (errs.password) {
      errors.value.password = Array.isArray(errs.password) ? errs.password[0] : errs.password
    } else {
      errors.value.general = authStore.error || 'Gagal mengganti password.'
    }
  }
}

async function handleLogout() {
  await authStore.logout()
}
</script>

<template>
  <div class="login-page" :class="themeClass">

    <!-- LEFT SIDE -->
    <div class="login-left">
      <div class="overlay"></div>

      <div class="left-content">
        <div class="brand-wrapper">
          <div class="brand-logo">
            <font-awesome-icon :icon="['fas', 'shield-halved']" class="fallback-icon" />
          </div>
          <div>
            <h1>PT. Duta Indomandiri.</h1>
            <p>CRM & Sales Management Platform</p>
          </div>
        </div>

        <div class="hero-text">
          <h2>Amankan Akun Anda</h2>
          <p>
            Akun Anda baru dibuat atau password-nya direset admin. Demi keamanan,
            ganti password sementara dengan password pribadi sebelum melanjutkan.
          </p>
        </div>
      </div>
    </div>

    <!-- RIGHT SIDE -->
    <div class="login-right">
      <div class="right-wrapper">

        <div v-if="!success" class="login-header">
          <h2>Ganti Password 🔐</h2>
          <p>
            <template v-if="displayName">Halo <b>{{ displayName }}</b>, </template>
            silakan ganti password Anda terlebih dahulu.
          </p>
        </div>

        <div class="login-card">

          <!-- SUCCESS -->
          <div v-if="success" class="success-state">
            <div class="success-icon-wrapper">
              <font-awesome-icon :icon="['fas', 'circle-check']" class="success-icon" />
            </div>
            <h2>Password Berhasil Diganti</h2>
            <p>Anda akan diarahkan ke halaman utama.</p>
          </div>

          <!-- FORM -->
          <div v-else>
            <Transition name="fade">
              <div v-if="errors.general" class="error-box">{{ errors.general }}</div>
            </Transition>

            <form @submit.prevent="handleSubmit">

              <!-- OLD PASSWORD -->
              <div class="form-group">
                <label>Password Lama / Sementara</label>
                <div class="input-wrapper">
                  <font-awesome-icon :icon="['fas', 'lock']" class="input-icon" />
                  <input
                    v-model="form.old_password"
                    :type="show.old ? 'text' : 'password'"
                    placeholder="Password yang dipakai untuk login tadi"
                    autocomplete="current-password"
                  />
                  <button type="button" class="toggle-password" @click="show.old = !show.old">
                    <font-awesome-icon :icon="show.old ? ['fas', 'eye-slash'] : ['fas', 'eye']" />
                  </button>
                </div>
                <small v-if="errors.old_password" class="field-error">{{ errors.old_password }}</small>
              </div>

              <!-- NEW PASSWORD -->
              <div class="form-group">
                <label>Password Baru</label>
                <div class="input-wrapper">
                  <font-awesome-icon :icon="['fas', 'lock']" class="input-icon" />
                  <input
                    v-model="form.password"
                    :type="show.new ? 'text' : 'password'"
                    placeholder="Minimal 6 karakter"
                    autocomplete="new-password"
                  />
                  <button type="button" class="toggle-password" @click="show.new = !show.new">
                    <font-awesome-icon :icon="show.new ? ['fas', 'eye-slash'] : ['fas', 'eye']" />
                  </button>
                </div>
                <small v-if="errors.password" class="field-error">{{ errors.password }}</small>
              </div>

              <!-- CONFIRM -->
              <div class="form-group">
                <label>Konfirmasi Password Baru</label>
                <div class="input-wrapper">
                  <font-awesome-icon :icon="['fas', 'lock']" class="input-icon" />
                  <input
                    v-model="form.password_confirmation"
                    :type="show.confirm ? 'text' : 'password'"
                    placeholder="Ulangi password baru"
                    autocomplete="new-password"
                  />
                  <button type="button" class="toggle-password" @click="show.confirm = !show.confirm">
                    <font-awesome-icon :icon="show.confirm ? ['fas', 'eye-slash'] : ['fas', 'eye']" />
                  </button>
                </div>
                <small v-if="errors.password_confirmation" class="field-error">
                  {{ errors.password_confirmation }}
                </small>
              </div>

              <button type="submit" class="login-btn" :disabled="loading">
                <font-awesome-icon v-if="loading" :icon="['fas', 'spinner']" class="spin" />
                <span>{{ loading ? 'Menyimpan...' : 'Simpan Password Baru' }}</span>
              </button>
            </form>
          </div>
        </div>

        <div class="login-footer">
          <a href="#" class="back-link" @click.prevent="handleLogout">
            <font-awesome-icon :icon="['fas', 'arrow-left']" />
            Keluar / login dengan akun lain
          </a>
        </div>

        <div class="login-footer copyright">© 2026 PT. Duta Indomandiri.</div>
      </div>
    </div>
  </div>
</template>

<style scoped>

.login-page {

  min-height: 100vh;

  display: flex;

  background: var(--bg-body, #f8fafc);

}



/* ========================================

   LEFT SIDE

======================================== */

.login-left {

  flex: 7;

  position: relative;

  overflow: hidden;

  display: flex;

  align-items: center;

  justify-content: center;

  padding: 40px;

  background:

    linear-gradient(

      135deg,

      #4f46e5,

      #6366f1,

      #818cf8

    );

}



.overlay {

  position: absolute;

  inset: 0;

  background:

    radial-gradient(

      circle at top right,

      rgba(255,255,255,0.15),

      transparent 40%

    );

}



.left-content {

  position: relative;

  z-index: 2;

  max-width: 520px;

  color: white;

}



.brand-wrapper {

  display: flex;

  align-items: center;

  gap: 16px;

  margin-bottom: 40px;

}



.brand-logo {

  width: 58px;

  height: 58px;

  border-radius: 16px;

  background: rgba(255,255,255,0.15);

  display: flex;

  align-items: center;

  justify-content: center;

  backdrop-filter: blur(10px);

}



.fallback-icon {

  font-size: 1.6rem;

}



.brand-wrapper h1 {

  margin: 0;

  font-size: 1.4rem;

  font-weight: 700;

}



.brand-wrapper p {

  margin: 4px 0 0;

  opacity: 0.8;

}



.hero-text h2 {

  font-size: 2.2rem;

  line-height: 1.2;

  margin-bottom: 20px;

  font-weight: 800;

}



.hero-text p {

  font-size: 1.05rem;

  line-height: 1.8;

  opacity: 0.9;

}



/* ========================================

   RIGHT SIDE

======================================== */

.login-right {

  flex: 3;

  display: flex;

  align-items: center;

  justify-content: center;

  padding: 40px 20px;

  background:

    var(--bg-body, #f8fafc);

}



.right-wrapper {

  width: 100%;

  max-width: 440px;

  display: flex;

  flex-direction: column;

}



/* ========================================

   HEADER

======================================== */

.login-header {

  margin-bottom: 24px;

}



.login-header h2 {

  margin: 0;

  font-size: 1.8rem;

  font-weight: 700;

  color:

    var(--text-primary, #1e293b);

}



.login-header p {

  margin-top: 6px;

  font-size: 0.95rem;

  color:

    var(--text-secondary, #64748b);

}



/* ========================================

   CARD

======================================== */

.login-card {

  width: 100%;

  background:

    var(--bg-card, #ffffff);

  border-radius: 20px;

  padding: 40px;

  box-shadow:

    0 4px 6px -1px rgba(0,0,0,0.02),

    0 10px 15px -3px rgba(210,214,219,0.25),

    0 20px 25px -5px rgba(210,214,219,0.08);



  border:

    1px solid

    var(--border-sidebar, #edf2f7);

}



/* ========================================

   ERROR

======================================== */

.error-box {

  padding: 14px 16px;

  border-radius: 12px;

  background:

    rgba(239,68,68,0.1);



  border:

    1px solid

    rgba(239,68,68,0.15);



  color: #ef4444;

  font-size: 0.88rem;

  margin-bottom: 20px;

}



.field-error {

  display: block;

  margin-top: 8px;

  color: #ef4444;

  font-size: 0.8rem;

}



/* ========================================

   FORM

======================================== */

.form-group {

  margin-bottom: 20px;

}



.form-group label {

  display: block;

  margin-bottom: 8px;

  font-size: 0.88rem;

  font-weight: 600;

  color:

    var(--text-primary, #1e293b);

}



.input-wrapper {

  position: relative;

}



.input-wrapper input {

  width: 100%;

  height: 50px;

  border-radius: 14px;

  border:

    1px solid

    var(--border-sidebar, #e2e8f0);



  background:

    var(--bg-card, #ffffff);



  padding: 0 48px;

  color:

    var(--text-primary, #1e293b);



  outline: none;

  transition: all 0.2s ease;

  font-size: 0.92rem;

}



.input-wrapper input:focus {

  border-color: #6366f1;



  box-shadow:

    0 0 0 4px

    rgba(99,102,241,0.12);

}



.input-icon {

  position: absolute;

  left: 16px;

  top: 50%;

  transform: translateY(-50%);

  color:

    var(--text-secondary, #64748b);

}



.toggle-password {

  position: absolute;

  right: 14px;

  top: 50%;

  transform: translateY(-50%);

  border: none;

  background: transparent;

  cursor: pointer;

  color:

    var(--text-secondary, #64748b);

}



/* ========================================

   BUTTON

======================================== */

.login-btn {

  width: 100%;

  height: 50px;

  border: none;

  border-radius: 14px;



  background:

    linear-gradient(

      135deg,

      #4f46e5,

      #6366f1

    );



  color: white;

  font-weight: 600;

  font-size: 0.95rem;

  cursor: pointer;



  transition: all 0.2s ease;



  display: flex;

  align-items: center;

  justify-content: center;

  gap: 10px;

}



.login-btn:hover {

  transform: translateY(-1px);



  box-shadow:

    0 10px 24px

    rgba(99,102,241,0.25);

}



.login-btn:disabled {

  opacity: 0.7;

  cursor: not-allowed;

}



/* ========================================

   SUCCESS

======================================== */

.success-state {

  text-align: center;

}



.success-icon-wrapper {

  width: 72px;

  height: 72px;



  margin: 0 auto 24px;



  border-radius: 50%;



  background:

    rgba(34,197,94,0.1);



  color: #22c55e;



  display: flex;

  align-items: center;

  justify-content: center;

}



.success-icon {

  font-size: 2rem;

}



.success-state h2 {

  font-size: 1.5rem;

  margin-bottom: 12px;



  color:

    var(--text-primary, #1e293b);

}



.success-state p {

  line-height: 1.7;

  color:

    var(--text-secondary, #64748b);



  margin-bottom: 24px;

}



/* ========================================

   FOOTER

======================================== */

.login-footer {

  margin-top: 24px;

  text-align: center;

}



.back-link {

  color:

    var(--text-secondary, #64748b);



  text-decoration: none;

  font-weight: 600;

}



.back-link:hover {

  color: #6366f1;

}



.copyright {

  margin-top: 12px;

  font-size: 0.8rem;

  opacity: 0.7;

}



/* ========================================

   ANIMATION

======================================== */

.spin {

  animation: spin 1s linear infinite;

}



@keyframes spin {

  from {

    transform:

      translateY(-50%)

      rotate(0deg);

  }



  to {

    transform:

      translateY(-50%)

      rotate(360deg);

  }

}



.fade-enter-active,

.fade-leave-active {

  transition: opacity 0.2s ease;

}



.fade-enter-from,

.fade-leave-to {

  opacity: 0;

}



/* ========================================

   RESPONSIVE

======================================== */

@media (max-width: 992px) {



  .login-left {

    display: none;

  }



  .login-right {

    width: 100%;

  }

}



@media (max-width: 576px) {



  .login-right {

    padding: 20px;

  }



  .login-card {

    padding: 30px 20px;

  }



  .login-header h2 {

    font-size: 1.5rem;

  }

}

</style>