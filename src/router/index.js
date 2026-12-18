import {
  createRouter,
  createWebHistory
} from 'vue-router'

import DefaultLayout from '@/layouts/DefaultLayout.vue'

import NotFoundView from '@/views/error/NotFoundView.vue'

import UnauthorizedView from '@/views/error/UnauthorizedView.vue'

import { useAuthStore } from '@/stores/authStore'
import { useSidebarStore } from '@/stores/sidebarStore'
import { usePermissionStore } from '@/stores/PermissionStore'



const routes = [

  /* ========================================
     ROOT
  ========================================= */

  {
    path: '/',
    redirect: '/home',
  },

  /* ========================================
     PUBLIC
  ========================================= */

  {
    path: '/home',
    name: 'Home',
    component: () =>
      import('@/views/home/HomeView.vue'),
  },

  {
    path: '/maps-tracking',
    name: 'MapsTracking',
    component: () =>
      import('@/views/home/MapsTrackingView.vue'),
  },

  {
    path: '/history/monitoring/sales/data',
    name: 'DataVisitsAllData',
    component: () =>
      import('@/views/home/DataVisitsAllDataView.vue'),
  },

  {
    path: '/dashboard/all-data',
    name: 'DashboardHome',
    component: () =>
      import('@/views/home/DashboardHomeView.vue'),
  },

  {
    path: '/activity/feed',
    name: 'ActivityFeed',
    component: () =>
      import('@/views/home/ActivityFeedView.vue'),
  },

  /* ========================================
     GUEST ONLY
  ========================================= */

  {
    path: '/login',
    name: 'Login',

    component: () =>
      import('@/views/auth/LoginView.vue'),

    meta: {
      guest: true
    }
  },

  {
    path: '/register',
    name: 'Register',

    component: () =>
      import('@/views/auth/RegisterView.vue'),

    meta: {
      guest: true
    }
  },

  {
    path: '/forgot-password',
    name: 'ForgotPassword',

    component: () =>
      import('@/views/auth/ForgotPasswordView.vue'),

    meta: {
      guest: true
    }
  },

  // Halaman wajib ganti password (akun baru / password direset admin).
  // Di luar DefaultLayout supaya tidak memanggil API lain yang diblokir backend.
  {
    path: '/change-password',
    name: 'ForceChangePassword',
    component: () =>
      import('@/views/auth/ForceChangePasswordView.vue'),
  },

  {
    path: '/user-reset-password',
    name: 'UserResetPassword',

    component: () =>
      import('@/views/auth/ResetPasswordView.vue'),

    meta: {
      guest: true
    }
  },

  /* ========================================
     AUTHENTICATED LAYOUT
  ========================================= */

  {
    path: '/app',

    component: DefaultLayout,

    meta: {
      auth: true
    },

    children: [

      /* ========================================
         ADMIN
      ========================================= */

      {
        path: 'administrator-dashboard',

        name: 'AdministratorDashboard',

        component: () =>
          import('@/views/administrator/dashboard/DashboardView.vue'),

        meta: {
          role: [1], title: 'Dashboard Admin IT'
        }
      },

      {
        path: 'administrator-menu',

        name: 'AdministratorMenu',

        component: () =>
          import('@/views/administrator/menu/MenuManagementView.vue'),

        meta: {
          role: [1],  title: 'Menu Management'
        }
      },

      {
        path: 'administrator-submenu',

        name: 'AdministratorSubMenu',

        component: () =>
          import('@/views/administrator/submenu/SubMenuManagementView.vue'),

        meta: {
          role: [1],  title: 'Sub Menu Management'
        }
      },


      {
        path: 'administrator-role',

        name: 'AdministratorRole',

        component: () =>
          import('@/views/administrator/role/RoleManagementView.vue'),

        meta: {
          role: [1],  title: 'Role Management'
        }
      },

      {
        path: 'administrator-users',

        name: 'AdministratorUsers',

        component: () =>
          import('@/views/administrator/user/UserManagementView.vue'),

        meta: {
          role: [1],  title: 'User Management'
        }
      },

      {
        path: 'setting-app-global',
        name: 'SettingAppGlobal',

        component: () =>
          import('@/views/administrator/setting/SettingAppGlobalView.vue'),

        meta: {
          role: [1],  title: 'Setting Management'
        }
      },


      {
        path: 'data-master-employee',
        name: 'MasterEmploye',

        component: () =>
          import('@/views/administrator/employe/EmployeManagementView.vue'),

        meta: {
          role: [1],  title: 'Employe Management'
        }
      },

      {
        path: 'data-master-branch',
        name: 'Master Branch',

        component: () =>
          import('@/views/administrator/cabang/CabangManagementView.vue'),

        meta: {
          role: [1],  title: 'Branch Management'
        }
      },


      {
        path: 'configuration-odoo',
        name: 'Configuration Odoo',

        component: () =>
          import('@/views/administrator/configOdoo/odooConfigurationView.vue'),

        meta: {
          role: [1],  title: 'Odoo Configuration'
        }
      },



      /* ========================================
         SALES
      ========================================= */

      {
        path: 'sales-home',

        name: 'SalesHome',

        component: () =>
          import('@/views/sales/home/HomeSalesView.vue'),

        meta: {
          role: [2], title: 'Sales Home'
        }
      },



      {
        path: 'master-product',
        name: 'Master Product',

        component: () =>
        import('@/views/sales/master/MasterProductView.vue'),
        meta: {
          role: [2], title: 'Master Product'
        }
      },

     




      /* ========================================
         MANAGER
      ========================================= */

      {
        path: 'manager-home',

        name: 'ManagerHome',

        component: () =>
          import('@/views/manager/home/HomeManagerView.vue'),

        meta: {
          role: [3], title: 'Homes'
        }
      },

      

      {
        path: 'setting-cover-area-sales',
        name: 'Sales Coverage',
        component: () =>
          import('@/views/admin/settingSalesCoverArea/settingCoverAreaSales.vue'),
        meta: {
          role: [3], title: 'Sales Coverage'
        }
      },

      {
        path: 'product-assignment-sales',
        name: 'Product Assignment',
        component: () =>
          import('@/views/admin/productAssignment/ProductAssignment.vue'),
        meta: {
          role: [3], title: 'Product Assignment'
        }
      },

      {
        path: 'customer-assignment-sales',
        name: 'Customer Assignment',
        component: () =>
          import('@/views/admin/customerAssignment/CustomerAssignment.vue'),
        meta: {
          role: [3], title: 'Customer Assignment'
        }
      },


      {
        path: 'consignment-locations',
        name: 'Consignment Locations',
        component: () =>
          import('@/views/admin/consignmentLocations/consignmentLocations.vue'),
        meta: {
          role: [3], title: 'Consignment Locations '
        }
      },
      

      {
        path: 'approvals',
        name: 'Approvals',
        component: () =>
          import('@/views/admin/approval/ApprovalCenter.vue'),
        meta: {
          role: [3], title: 'Approvals '
        }
      },

      {
        path: 'planning-visits',
        name: 'Planning Visits',
        component: () =>
          import('@/views/admin/planningVisits/visitPlanning.vue'),
        meta: {
          role: [3], title: 'Planning Visits'
        }
      },

      {
        path: 'visit-report',
        name: 'Visit Report',
        component: () =>
          import('@/views/admin/visitReport/VisitReport.vue'),
        meta: {
          role: [3], title: 'Visit Report'
        }
      },


      {
        path: 'sales-odoo-report',
        name: 'Sales Reporting',
        component: () =>
          import('@/views/admin/salesReport/SalesReport.vue'),
        meta: {
          role: [3], title: 'Sales Reporting'
        }
      },


      {
        path: 'receivable-report',
        name: 'Receivable Reporting',
        component: () =>
          import('@/views/admin/salesReport/ReceivableReport.vue'),
        meta: {
          role: [3], title: 'Receivable Reporting'
        }
      },

      {
        path: 'sales-funnel',
        name: 'Sales Funnel',
        component: () =>
          import('@/views/admin/salesReport/SalesFunnel.vue'),
        meta: {
          role: [3], title: 'Sales Funnel'
        }
      },

      {
        path: 'population-report',
        name: 'Population Report',
        component: () =>
          import('@/views/admin/populationReport/PopulationReport.vue'),
        meta: {
          role: [3], title: 'Population Report'
        }
      },


      {
        path: 'target-visit-web',
        name: 'Target Visit',
        component: () =>
          import('@/views/admin/target/VisitTargetWeb.vue'),
        meta: {
          role: [3], title: 'Target Visit'
        }
      },


     {
        path: 'target-sales-web',
        name: 'Target Sales',
        component: () =>
          import('@/views/admin/target/SalesTargetWeb.vue'),
        meta: {
          role: [3], title: 'Target Sales'
        }
      },

      {
        path: 'inventory-report',
        name: 'Inventory Report',
        component: () =>
          import('@/views/admin/inventoryReport/InventoryReport.vue'),
        meta: {
          role: [3], title: 'Inventory Report'
        }
      },



      // ── Notification Center: SENGAJA tidak dikasih `role` meta --
      // halaman ini dipakai SEMUA role (Admin/Sales/Manager), bukan
      // cuma Manager. Tab "Notifikasi Saya" & "Reminder Saya" terbuka
      // buat siapa saja; tab "Kelola Notifikasi" sudah di-gate sendiri
      // di dalam notificationCenter.vue lewat canCreate (permission),
      // jadi tidak perlu dibatasi lagi di level route. Supaya semua
      // role bisa buka route ini (termasuk yang belum tentu punya menu
      // "Notification Center" di sidebar-nya), path-nya juga didaftarkan
      // di `sharedPages` pada router guard di bawah -- sama seperti
      // /app/profile & /app/settings. ──
      {
        path: 'notification-center',
        name: 'Notification',
        component: () =>
          import('@/views/notification/notificationCenter.vue'),
        meta: {
          title: 'My Notif'
        }
      },

     

      // admin home page
      {
        path: 'admin-home',

        name: 'AdminHome',

        component: () =>
          import('@/views/admin/home/homeAdminView.vue'),

        meta: {
          role: [4], title: 'Admin Home'
        }
      },

       {
        path: 'branch-manager-home',

        name: 'BranchManagerHome',

        component: () =>
          import('@/views/branchManagers/home/homeBranchManagerView.vue'),

        meta: {
          role: [5], title: 'Branch Manager Home'
        }
      },


      {
        path: 'supervisor-home',

        name: 'SupervisorHome',

        component: () =>
          import('@/views/Supervisor/home/homeSupervisorView.vue'),

        meta: {
          role: [6], title: 'Supervisor Home'
        }
      },

      {
        path: 'delivery-home',

        name: 'DeliveryHome',

        component: () =>
          import('@/views/delivery/home/homeDeliveryView.vue'),

        meta: {
          role: [6], title: 'Delivery Home'
        }
      },


      {
        path: 'customer-home',

        name: 'CustomerHome',

        component: () =>
          import('@/views/customers/home/homeCustomersView.vue'),

        meta: {
          role: [6], title: 'Customer Home'
        }
      },

      /* ========================================
         SHARED
      ========================================= */

      {
        path: 'profile',

        name: 'Profile',

        component: () =>
          import('@/views/global/profile/ProfileView.vue'),
      },

      {
        path: 'settings',

        name: 'Settings',

        component: () =>
          import('@/views/global/settings/SettingsView.vue'),
      },

      {
        path: 'table',

        name: 'Table',

        component: () =>
          import('@/views/template/table/TableView.vue'),
      },

      {
        path: 'table-with-components',

        name: 'TableWithComponents',

        component: () =>
          import('@/views/template/table/TableWithComponentsView.vue'),
      },

      {
        path: 'modal-demo',

        name: 'ModalDemo',

        component: () =>
          import('@/views/template/modal/ModalTemplateView.vue'),
      },
    ]
  },

  /* ========================================
     ERROR PAGE
  ========================================= */

  {
    path: '/unauthorized',

    name: 'Unauthorized',

    component: UnauthorizedView
  },

  {
    path: '/:pathMatch(.*)*',

    name: 'NotFound',

    component: NotFoundView
  }
]

const router = createRouter({

  history: createWebHistory(),

  routes,
})

/* ========================================
   ROUTER GUARD
======================================== */
// router/index.js
router.beforeEach((to, from) => {
  const authStore    = useAuthStore()
  const sidebarStore = useSidebarStore()
  const permissionStore = usePermissionStore()

  const publicPages = ['/login', '/register', '/forgot-password', '/home','/user-reset-password/', '/maps-tracking', '/history/monitoring/sales/data','/dashboard/all-data','/activity/feed']
  const authRequired = !publicPages.includes(to.path)

  //  Belum login → /login
  if (authRequired && !authStore.isLoggedIn) {
    return '/login'
  }

  //  Wajib ganti password → semua halaman selain /change-password dikunci
  if (authStore.isLoggedIn && authStore.mustChangePassword) {
    return to.path === '/change-password' ? true : '/change-password'
  }

  //  Tidak wajib ganti password → halaman ini tidak dipakai
  if (to.path === '/change-password') {
    return authStore.isLoggedIn ? '/app/settings' : '/login'
  }

  //  Sudah login akses /login → dashboard sesuai role
  if (authStore.isLoggedIn && to.path === '/login') {
    const roleMap = {
      1: '/app/administrator-dashboard',
      2: '/app/sales-home',
      3: '/app/manager-home',
      4: '/app/admin-home',
      5: '/app/branch-manager-home',
      6: '/app/supervisor-home',
      7: '/app/delivery-home',
      8: '/app/customer-home',
    }
    return roleMap[authStore.roleId] || '/app/administrator-dashboard'
  }

  //  Cek permission berdasarkan submenu URL yang user punya akses
  if (to.path.startsWith('/app/') && sidebarStore.sections.length) {

    // Kumpulkan semua URL yang boleh diakses user ini
    const allowedUrls = []

    sidebarStore.sections.forEach(section => {
      section.items.forEach(item => {
        if (item.to) allowedUrls.push(item.to)

        if (item.children) {
          item.children.forEach(child => {
            if (child.to) allowedUrls.push(child.to)
          })
        }
      })
    })

    // console.log('allowedUrls:', allowedUrls)
    // console.log('to.path:', to.path)

    // Halaman shared yang selalu boleh diakses -- terlepas dari
    // menu/permission per role. notification-center masuk sini karena
    // dipakai SEMUA role (Admin/Sales/Manager), bukan cuma yang
    // kebetulan punya menu "Notification Center" di sidebar-nya.
    const sharedPages = [
      '/app/profile',
      '/app/settings',
      '/app/unauthorized',
      '/app/notification-center',
    ]

    if (
      !allowedUrls.includes(to.path) &&
      !sharedPages.includes(to.path)
    ) {
      return '/unauthorized'
    }
  }

  //  Cek permission berdasarkan URL
  if (to.path.startsWith('/app/')) {
    const sharedPages = ['/app/profile', '/app/settings', '/app/unauthorized', '/app/notification-center']

    if (
      !sharedPages.includes(to.path) &&
      permissionStore.permissions &&
      Object.keys(permissionStore.permissions).length > 0 &&
      !permissionStore.isAllowed(to.path)
    ) {
      return '/unauthorized'
    }
  }


  return true
})
export default router