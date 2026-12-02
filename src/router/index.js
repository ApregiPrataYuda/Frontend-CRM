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


      // {
      //   path: 'sales-timesheets-leave-attendance',

      //   name: 'SalesTimesheetsLeaveAttendance',

      //   component: () =>
      //     import('@/views/sales/attendance/AttendanceView.vue'),

      //   meta: {
      //     role: [2], title: 'Sales Attendance'
      //   }
      // },


      //  {
      //   path: 'sales-timesheets-leave-reports',

      //   name: 'SalesTimesheetsLeaveReports',

      //   component: () =>
      //     import('@/views/sales/attendance/ReportAttendanceView.vue'),

      //   meta: {
      //     role: [2], title: 'Attendance Reports'
      //   }
      // },

      // {
      //   path: 'sales-timesheets-leave-reports-history',

      //   name: 'SalesTimesheetsLeaveReportsHistory',

      //   component: () =>
      //     import('@/views/sales/attendance/AttendanceHistoryView.vue'),

      //   meta: {
      //     role: [2], title: 'Reports History'
      //   }
      // },



      // {
      //   path: 'sales-leads',
      //   name: 'SalesLeads',

      //   component: () =>
      //     import('@/views/sales/leads/LeadsManagementView.vue'),

      //   meta: {
      //     role: [2], title: 'Leads'
      //   }
      // },

      // {
      //   path: 'data-master-leads-assign',
      //   name: 'SalesLeadsAssign',

      //   component: () =>
      //     import('@/views/sales/leads/LeadsAssigntToSalesView.vue'),

      //   meta: {
      //     role: [2], title: 'Leads Assignment'
      //   }
      // },

      // {
      //   path: 'sales-customers',
      //   name: 'SalesCustomers',

      //   component: () =>
      //     import('@/views/sales/customers/CustomersManagementView.vue'),

      //   meta: {
      //     role: [2], title: 'Customers'
      //   }
      // },

      // {
      //   path: 'sales-visit',
      //   name: 'SalesVisit',

      //   component: () =>
      //     import('@/views/sales/visit/SalesVisitView.vue'),

      //   meta: {
      //     role: [2], title: 'Sales Visit'
      //   }
      // },


      // {
      //   path: 'sales-follow-up',
      //   name: 'SalesFollowUp',

      //   component: () =>
      //     import('@/views/sales/followup/FollowUpManagementView.vue'),

      //   meta: {
      //     role: [2], title: 'Follow UP'
      //   }
      // },


      // {
      //   path: 'customer-history',
      //   name: 'Customer History',

      //   component: () =>
      //   import('@/views/sales/customers/CustomersPopulationView.vue'),
      //   meta: {
      //     role: [2], title: 'Customer History'
      //   }
      // },

      // {
      //   path: 'customer-population',
      //   name: 'Customer Population',

      //   component: () =>
      //   import('@/views/sales/customers/CustomersProductPopulationView.vue'),
      //   meta: {
      //     role: [2], title: 'Customer Population'
      //   }
      // },


      {
        path: 'master-product',
        name: 'Master Product',

        component: () =>
        import('@/views/sales/master/MasterProductView.vue'),
        meta: {
          role: [2], title: 'Master Product'
        }
      },

      // {
      //   path: 'sales-target-visit',
      //   name: 'My Target Visit',

      //   component: () =>
      //   import('@/views/sales/visit/TargetSalesView.vue'),
      //   meta: {
      //     role: [2], title: 'My Target Visit'
      //   }
      // },

      // {
      //   path: 'sales-planning',
      //   name: 'My Planning',

      //   component: () =>
      //   import('@/views/sales/plan/myVisitPlanView.vue'),
      //   meta: {
      //     role: [2], title: 'My Planning'
      //   }
      // },

      // {
      //   path: 'sales-target',
      //   name: 'My Target Sales',

      //   component: () =>
      //   import('@/views/sales/target/mySalesTargetView.vue'),
      //   meta: {
      //     role: [2], title: 'My Target Sales'
      //   }
      // },



      // {
      //   path: 'reports-sales',

      //   name: 'SalesReports',

      //   component: () =>
      //     import('@/views/template/reports/ReportsSalesView.vue'),

      //   meta: {
      //     role: [2]
      //   }
      // },

      // {
      //   path: 'user-guide',

      //   name: 'User Guide',

      //   component: () =>
      //     import('@/views/global/settings/userGuideView.vue'),

      //   meta: {
      //     role: [2]
      //   }
      // },

      // {
      //   path: 'sales-expenses',
      //   name: 'Expenses',
      //   component: () =>
      //     import('@/views/sales/expense/expensesView.vue'),
      //   meta: {
      //     role: [2]
      //   }
      // },

      // {
      //   path: 'sales-quotation',
      //   name: 'Quotation',
      //   component: () =>
      //     import('@/views/sales/quotation/quotationView.vue'),
      //   meta: {
      //     role: [2]
      //   }
      // },

      // {
      //   path: 'sales/products-catalog-sales',
      //   name: 'Products Catalog',
      //   component: () =>
      //     import('@/views/sales/catalog/productCatalogSalesView.vue'),
      //   meta: {
      //     role: [2]
      //   }
      // },



      // {
      //   path: 'contact',
      //   name: 'Contact',
      //   component: () =>
      //     import('@/views/sales/contact/contactView.vue'),
      //   meta: {
      //     role: [2]
      //   }
      // },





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

      // {
      //   path: 'activity-sales-reports',

      //   name: 'Activity Sales',

      //   component: () =>
      //     import('@/views/manager/activity/salesActivityView.vue'),

      //   meta: {
      //     role: [3], title: 'Activity Sales'
      //   }
      // },

      // {
      //   path: 'manager-target-visit',

      //   name: 'Target Visit',

      //   component: () =>
      //     import('@/views/manager/visits/targetVisitView.vue'),

      //   meta: {
      //     role: [3], title: 'Target Visit'
      //   }
      // },



      // {
      //   path: 'manager-sales-target',

      //   name: 'Sales Target',

      //   component: () =>
      //     import('@/views/manager/target/salesTargetManagementView.vue'),

      //   meta: {
      //     role: [3], title: 'Sales Target'
      //   }
      // },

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
        

      // {
      //   path: 'reports-manager',

      //   name: 'ManagerReports',

      //   component: () =>
      //     import('@/views/template/reports/ReportsManagerView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },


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

      // {
      //   path: 'manager-executive-summary-report',

      //   name: 'Summary Report',

      //   component: () =>
      //     import('@/views/manager/executiveSummary/executiveSummaryView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-sales-performance-report',

      //   name: 'Sales Performance',

      //   component: () =>
      //     import('@/views/manager/salesPerformance/salesPerformanceView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },


      // {
      //   path: 'manager-follow-up-report',

      //   name: 'Follow Up Report',

      //   component: () =>
      //     import('@/views/manager/followUp/FollowUpReportView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-visit-report',

      //   name: 'Visit Report',

      //   component: () =>
      //     import('@/views/manager/visits/visitsView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-sales-pipeline-report',

      //   name: 'Sales Pipeline Report',

      //   component: () =>
      //     import('@/views/manager/salesPipeline/SalesPipelineView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },


      // {
      //   path: 'manager-activity-report',

      //   name: 'Activity Report',

      //   component: () =>
      //     import('@/views/manager/activity/activityView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-customer-report',

      //   name: 'Customer Analytics',

      //   component: () =>
      //     import('@/views/manager/customers/customersView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-conversion-report',

      //   name: 'Conversion Analytics',

      //   component: () =>
      //     import('@/views/manager/conversion/conversionView.vue'),

      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-lead-report',
      //   name: 'Lead Analytics',
      //   component: () =>
      //     import('@/views/manager/lead/leadView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },


      // {
      //   path: 'manager-complaint-report',
      //   name: 'Complaint Analytics',
      //   component: () =>
      //     import('@/views/manager/complaint/complaintView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-potential-order-report',
      //   name: 'Potential Order Analytics',
      //   component: () =>
      //     import('@/views/manager/potensialOrder/potensialOrderView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'manager-kpi-report',
      //   name: 'KPI Analytics',
      //   component: () =>
      //     import('@/views/manager/kpi/kpiView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'approval-customers',
      //   name: 'Approvals Customer',
      //   component: () =>
      //     import('@/views/manager/approvalCustomers/approvalCustomersView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },


      // {
      //   path: 'approval-expenses',
      //   name: 'Approvals Expenses',
      //   component: () =>
      //     import('@/views/manager/expenses/expensesApproval.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'lists-qoutations',
      //   name: 'Lists Quotation',
      //   component: () =>
      //     import('@/views/manager/quotation/quotationView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'product-by-sales-report',
      //   name: 'Product By Sales Report',
      //   component: () =>
      //     import('@/views/manager/reportProductBySales/reportProductBySalesView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'approval-branch-customers',
      //   name: 'Approvals Branch Customer',
      //   component: () =>
      //     import('@/views/manager/approvalCustomers/approvalBranchCustomersView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'contact/list',
      //   name: 'Contact List',
      //   component: () =>
      //     import('@/views/manager/contact/contactView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },


      // {
      //   path: 'catalog/category/product',
      //   name: 'Catalog Category',
      //   component: () =>
      //     import('@/views/manager/catalog/category/categoryCatalogView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'product/catalog',
      //   name: 'Catalog Product',
      //   component: () =>
      //     import('@/views/manager/catalog/productCatalog/productCatalogManagement.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },

      // {
      //   path: 'reassignment-sales',
      //   name: 'Reassignment Sales Page',
      //   component: () =>
      //     import('@/views/manager/reassignment/reassigmentSalesView.vue'),
      //   meta: {
      //     role: [3]
      //   }
      // },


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