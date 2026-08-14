import React, { useState, useEffect } from 'react'
import { Plus, Edit, Trash2, Search, User, Shield, UserCheck, Eye, EyeOff, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { validateTemporaryPassword, getTemporaryPasswordRequirements } from '../utils/passwordPolicy';

interface User {
  id: string
  username: string
  role: string
  first_login: boolean
  created_at: string
  email?: string
  title: 'Mr' | 'Mrs' | 'Ms' | 'Dr'
  first_name: string
  last_name: string
  employee_id?: string
  phone_number: string
}

export const UserManagement: React.FC = () => {
  const { user, isOnline } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    role: 'Sales Rep',
    title: 'Mr' as 'Mr' | 'Mrs' | 'Ms' | 'Dr',
    first_name: '',
    last_name: '',
    employee_id: '',
    phone_number: ''
  })
  const [error, setError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [phoneDuplicateWarning, setPhoneDuplicateWarning] = useState<{exists: boolean; user?: string}>({exists: false})
  const [checkingPhone, setCheckingPhone] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const PAGE_SIZE = 20

  const roles = ['Super Admin', 'Admin', 'Sales Rep', 'Security Guard', 'Order Manager', 'Finance Admin']
  const titles = ['Mr', 'Mrs', 'Ms', 'Dr']

  const INTERNAL_USER_MANAGEMENT_TOKEN = import.meta.env.VITE_INTERNAL_USER_MANAGEMENT_TOKEN
  console.log('UserManagement: VITE_INTERNAL_USER_MANAGEMENT_TOKEN is set:', !!INTERNAL_USER_MANAGEMENT_TOKEN);

  useEffect(() => {
    if (!editingUser) {
      const firstName = formData.first_name.trim();
      const lastName = formData.last_name.trim();

      if (firstName && lastName) {
        const generatedUsername = `${firstName}.${lastName}`
          .toLowerCase()
          .replace(/\s+/g, '.')
          .replace(/[^a-z0-9.]/g, '');

        setFormData(prev => ({ ...prev, username: generatedUsername }));
      } else if (formData.username && (!firstName || !lastName)) {
        setFormData(prev => ({ ...prev, username: '' }));
      }
    }
  }, [formData.first_name, formData.last_name, editingUser]);

  useEffect(() => {
    if (user?.role === 'Super Admin') {
      fetchUsers()
    }
  }, [user])

  useEffect(() => {
    const checkPhoneDuplicate = async () => {
      const phoneNumber = formData.phone_number.trim();
      if (!phoneNumber || !phoneNumber.startsWith('+94') || phoneNumber.length !== 12) {
        setPhoneDuplicateWarning({exists: false});
        return;
      }

      setCheckingPhone(true);
      try {
        let query = supabase
          .from('users')
          .select('id, username, first_name, last_name')
          .eq('phone_number', phoneNumber);

        if (editingUser) {
          query = query.neq('id', editingUser.id);
        }

        const { data, error } = await query;

        if (error) throw error;

        if (data && data.length > 0) {
          const existingUser = data[0];
          const displayName = `${existingUser.first_name} ${existingUser.last_name}`.trim() || existingUser.username;
          setPhoneDuplicateWarning({
            exists: true,
            user: displayName
          });
        } else {
          setPhoneDuplicateWarning({exists: false});
        }
      } catch (error) {
        console.error('Error checking phone duplicate:', error);
        setPhoneDuplicateWarning({exists: false});
      } finally {
        setCheckingPhone(false);
      }
    };

    const debounceTimer = setTimeout(() => {
      checkPhoneDuplicate();
    }, 500);

    return () => clearTimeout(debounceTimer);
  }, [formData.phone_number, editingUser]);

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm])

  const fetchUsers = async () => {
    try {
      const cacheKey = 'user_management_data'
      if (!isOnline) {
        const cachedData = localStorage.getItem(cacheKey)
        if (cachedData) {
          setUsers(JSON.parse(cachedData))
          setLoading(false)
          return
        }
      }

      const { data, error } = await supabase
        .from('users')
        .select('id, username, role, first_login, created_at, email, title, first_name, last_name, employee_id, phone_number')
        .order('created_at', { ascending: false })

      if (error) throw error
      
      localStorage.setItem(cacheKey, JSON.stringify(data))
      setUsers(data || [])
    } catch (error) {
      console.error('Error fetching users:', error)
      const cachedData = localStorage.getItem('user_management_data')
      if (cachedData) {
        setUsers(JSON.parse(cachedData))
      } else {
        setUsers([])
      }
    } finally {
      setLoading(false)
    }
  }

  const validatePassword = (password: string): string | null => {
    const validation = validateTemporaryPassword(password);
    if (!validation.isValid) {
      return validation.errors.join('. ');
    }
    return null;
  };

  const validatePhoneNumber = (phoneNumber: string): string | null => {
    if (!phoneNumber.startsWith('+94')) {
      return 'Phone number must start with +94 (Sri Lanka country code)';
    }
    
    const numberPart = phoneNumber.substring(3);
    if (!/^\d+$/.test(numberPart)) {
      return 'Phone number must contain only digits after the country code';
    }
    
    if (phoneNumber.length !== 12) {
      return 'Phone number must be exactly 9 digits after +94 (e.g., +94716265567)';
    }
    
    return null;
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')

    try {
      const phoneError = validatePhoneNumber(formData.phone_number);
      if (phoneError) {
        throw new Error(phoneError);
      }

      let duplicateQuery = supabase
        .from('users')
        .select('id, username, first_name, last_name')
        .eq('phone_number', formData.phone_number);
      
      if (editingUser) {
        duplicateQuery = duplicateQuery.neq('id', editingUser.id);
      }
      
      const { data: existingUsers, error: duplicateError } = await duplicateQuery;
      
      if (duplicateError) {
        console.error('Error checking duplicate phone:', duplicateError);
      } else if (existingUsers && existingUsers.length > 0) {
        const existingUser = existingUsers[0];
        const displayName = `${existingUser.first_name} ${existingUser.last_name}`.trim() || existingUser.username;
        throw new Error(`This phone number is already registered to ${displayName}. Please use a different phone number.`);
      }

      if ((!editingUser || formData.password.trim()) && formData.password) {
        const passwordError = validatePassword(formData.password)
        if (passwordError) {
          throw new Error(passwordError)
        }
      }

      if (!INTERNAL_USER_MANAGEMENT_TOKEN) {
        throw new Error("Internal user management token is not configured.")
      }

      let response
      if (editingUser) {
        response = await supabase.functions.invoke('manage-users', {
          body: {
            action: 'update',
            userId: editingUser.id,
            userData: {
              username: formData.username,
              email: formData.email || null,
              password: formData.password.trim() || undefined,
              role: formData.role,
              title: formData.title,
              first_name: formData.first_name,
              last_name: formData.last_name,
              employee_id: formData.employee_id || null,
              phone_number: formData.phone_number,
            },
          },
          headers: {
            'X-Internal-Function-Token': INTERNAL_USER_MANAGEMENT_TOKEN,
          },
        })
      } else {
        response = await supabase.functions.invoke('manage-users', {
          body: {
            action: 'create',
            userData: {
              username: formData.username,
              email: formData.email || null,
              password: formData.password,
              role: formData.role,
              title: formData.title,
              first_name: formData.first_name,
              last_name: formData.last_name,
              employee_id: formData.employee_id || null,
              phone_number: formData.phone_number,
            },
          },
          headers: {
            'X-Internal-Function-Token': INTERNAL_USER_MANAGEMENT_TOKEN,
          },
        })
      }

      if (response.error) {
        const errorMsg = response.error.message || 'Edge function error';
        if (errorMsg.includes('phone number') || errorMsg.includes('already in use')) {
          throw new Error(errorMsg);
        }
        throw new Error(errorMsg);
      }
      if (!response.data.success) {
        const errorMsg = response.data.error || 'User operation failed via Edge Function';
        if (errorMsg.includes('phone number') || errorMsg.includes('already in use')) {
          throw new Error(errorMsg);
        }
        throw new Error(errorMsg);
      }

      await fetchUsers()
      setShowModal(false)
      setEditingUser(null)
      setFormData({ 
        username: '', 
        email: '', 
        password: '', 
        role: 'Sales Rep',
        title: 'Mr',
        first_name: '',
        last_name: '',
        employee_id: '',
        phone_number: ''
      })
      setShowPassword(false)
      setPhoneDuplicateWarning({exists: false})
    } catch (error: any) {
      console.error('Error saving user:', error)
      setError(error.message || 'Failed to save user')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteUser = async (id: string) => {
    if (!confirm('Are you sure you want to delete this user?')) return

    try {
      if (!INTERNAL_USER_MANAGEMENT_TOKEN) {
        throw new Error("Internal user management token is not configured.")
      }

      const response = await supabase.functions.invoke('manage-users', {
        body: {
          action: 'delete',
          userId: id,
        },
        headers: {
          'X-Internal-Function-Token': INTERNAL_USER_MANAGEMENT_TOKEN,
        },
      })

      if (response.error) {
        throw new Error(response.error.message || 'Edge function error')
      }
      if (!response.data.success) {
        throw new Error(response.data.error || 'User deletion failed via Edge Function')
      }

      await fetchUsers()
    } catch (error: any) {
      console.error('Error deleting user:', error)
      setError(error.message || 'Failed to delete user')
    }
  }

  const handleEditUser = (userToEdit: User) => {
    setEditingUser(userToEdit)
    setFormData({
      username: userToEdit.username,
      email: userToEdit.email || '',
      password: '',
      role: userToEdit.role,
      title: userToEdit.title,
      first_name: userToEdit.first_name,
      last_name: userToEdit.last_name,
      employee_id: userToEdit.employee_id || '',
      phone_number: userToEdit.phone_number
    })
    setError('')
    setShowPassword(false)
    setPhoneDuplicateWarning({exists: false})
    setShowModal(true)
  }

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'Super Admin': return <Shield className="w-5 h-5 text-purple-600" />
      case 'Admin': return <UserCheck className="w-5 h-5 text-blue-600" />
      case 'Sales Rep': return <User className="w-5 h-5 text-green-600" />
      case 'Security Guard': return <Eye className="w-5 h-5 text-orange-600" />
      default: return <User className="w-5 h-5 text-gray-600" />
    }
  }

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'Super Admin': return 'bg-purple-100 text-purple-800'
      case 'Admin': return 'bg-blue-100 text-blue-800'
      case 'Sales Rep': return 'bg-green-100 text-green-800'
      case 'Security Guard': return 'bg-orange-100 text-orange-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const filteredUsers = users.filter(u =>
    u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.role.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.first_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.last_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.employee_id?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const totalPages = Math.ceil(filteredUsers.length / PAGE_SIZE)
  const paginatedUsers = filteredUsers.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  )

  if (user?.role !== 'Super Admin') {
    return (
      <div className="p-6">
        <div className="text-center py-12">
          <Shield className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-gray-900 mb-2">Access Denied</h2>
          <p className="text-gray-600">Only Super Admins can manage users.</p>
        </div>
      </div>
    )
  }

  if (loading && users.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading users...</div>
      </div>
    )
  }

  return (
    <div className="p-6">
      <div className="sticky top-0 z-20 bg-white pt-6 pb-6 mb-6 border-b shadow-sm -mx-6 px-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-4">
          <h1 className="text-2xl font-bold text-gray-900">User Management</h1>
          <button
            onClick={() => {
              setShowModal(true)
              setEditingUser(null)
              setFormData({ 
                username: '', 
                email: '', 
                password: '', 
                role: 'Sales Rep',
                title: 'Mr',
                first_name: '',
                last_name: '',
                employee_id: '',
                phone_number: ''
              })
              setError('')
              setShowPassword(false)
              setPhoneDuplicateWarning({exists: false})
            }}
            className="flex items-center px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add User
          </button>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search users by name, username, role, or employee ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent shadow-sm"
          />
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <div className="block md:hidden">
          <div className="space-y-2">
            {paginatedUsers.map((u) => (
              <div key={u.id} className="bg-white border border-gray-200 rounded-lg p-3 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center flex-1 min-w-0">
                    <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center mr-3 flex-shrink-0">
                      {getRoleIcon(u.role)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-sm font-semibold text-gray-900 truncate">
                        {u.title} {u.first_name} {u.last_name}
                      </h3>
                      <div className="flex items-center mt-1">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${getRoleColor(u.role)}`}>
                          {u.role}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2 ml-3">
                    <button
                      onClick={() => handleEditUser(u)}
                      className="p-2.5 text-blue-600 bg-blue-100 rounded-full hover:bg-blue-200 touch-manipulation"
                      title="Edit user"
                    >
                      <Edit className="w-5 h-5" />
                    </button>
                    {u.id !== user?.id && (
                      <button
                        onClick={() => handleDeleteUser(u.id)}
                        className="p-2.5 text-red-600 bg-red-100 rounded-full hover:bg-red-200 touch-manipulation"
                        title="Delete user"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
                
                <div className="space-y-1 text-xs ml-11">
                  <div className="flex items-start">
                    <span className="text-gray-500 font-medium w-16 flex-shrink-0">Username:</span>
                    <span className="text-gray-700 flex-1">{u.username}</span>
                  </div>
                  {u.email && (
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-16 flex-shrink-0">Email:</span>
                      <span className="text-gray-700 flex-1">{u.email}</span>
                    </div>
                  )}
                  {u.employee_id && (
                    <div className="flex items-start">
                      <span className="text-gray-500 font-medium w-16 flex-shrink-0">Emp ID:</span>
                      <span className="text-gray-700 flex-1">{u.employee_id}</span>
                    </div>
                  )}
                  <div className="flex items-start">
                    <span className="text-gray-500 font-medium w-16 flex-shrink-0">Phone:</span>
                    <span className="text-gray-700 flex-1">{u.phone_number}</span>
                  </div>
                  <div className="flex items-start">
                    <span className="text-gray-500 font-medium w-16 flex-shrink-0">Status:</span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                      u.first_login ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800'
                    }`}>
                      {u.first_login ? 'First Login' : 'Active'}
                    </span>
                  </div>
                  <div className="flex items-start">
                    <span className="text-gray-500 font-medium w-16 flex-shrink-0">Created:</span>
                    <span className="text-gray-700 flex-1">{new Date(u.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="hidden md:block">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    User Details
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Role
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Contact Info
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Created
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {paginatedUsers.map((u, index) => (
                  <tr key={u.id} className={`${index % 2 === 0 ? 'bg-gray-50' : 'bg-white'} hover:bg-gray-100`}>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        {getRoleIcon(u.role)}
                        <div className="ml-3">
                          <div className="text-sm font-medium text-gray-900">
                            {u.title} {u.first_name} {u.last_name}
                          </div>
                          <div className="text-sm text-gray-500">@{u.username}</div>
                          {u.employee_id && (
                            <div className="text-xs text-gray-400">ID: {u.employee_id}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getRoleColor(u.role)}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      <div>
                        {u.email && <div className="text-gray-900">{u.email}</div>}
                        <div className="text-gray-500">{u.phone_number}</div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        u.first_login ? 'bg-yellow-100 text-yellow-800' : 'bg-green-100 text-green-800'
                      }`}>
                        {u.first_login ? 'First Login' : 'Active'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <div className="flex space-x-2">
                        <button
                          onClick={() => handleEditUser(u)}
                          className="p-2 text-blue-600 hover:text-blue-900 rounded-full hover:bg-blue-100"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        {u.id !== user?.id && (
                          <button
                            onClick={() => handleDeleteUser(u.id)}
                            className="p-2 text-red-600 hover:text-red-900 rounded-full hover:bg-red-100"
                            title="Delete user"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {filteredUsers.length > PAGE_SIZE && (
        <div className="flex items-center justify-between px-4 py-3 bg-white border-t border-gray-200 sm:px-6 mt-4 rounded-lg shadow">
          <div className="flex flex-1 justify-between sm:hidden">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="relative inline-flex items-center px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="relative ml-3 inline-flex items-center px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
          <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
            <div>
              <p className="text-sm text-gray-700">
                Showing <span className="font-medium">{(currentPage - 1) * PAGE_SIZE + 1}</span> to{' '}
                <span className="font-medium">{Math.min(currentPage * PAGE_SIZE, filteredUsers.length)}</span> of{' '}
                <span className="font-medium">{filteredUsers.length}</span> users
              </p>
            </div>
            <div>
              <nav className="isolate inline-flex -space-x-px rounded-md shadow-sm" aria-label="Pagination">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="relative inline-flex items-center rounded-l-md px-2 py-2 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span className="sr-only">Previous</span>
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  let pageNum: number;
                  if (totalPages <= 5) {
                    pageNum = i + 1;
                  } else if (currentPage <= 3) {
                    pageNum = i + 1;
                  } else if (currentPage >= totalPages - 2) {
                    pageNum = totalPages - 4 + i;
                  } else {
                    pageNum = currentPage - 2 + i;
                  }
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`relative inline-flex items-center px-4 py-2 text-sm font-semibold ${
                        currentPage === pageNum
                          ? 'z-10 bg-red-600 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600'
                          : 'text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="relative inline-flex items-center rounded-r-md px-2 py-2 text-gray-400 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus:z-20 focus:outline-offset-0 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span className="sr-only">Next</span>
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </nav>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-6">
              {editingUser ? 'Edit User' : 'Add New User'}
            </h2>
            
            <form onSubmit={handleSaveUser} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Title
                </label>
                <select
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value as 'Mr' | 'Mrs' | 'Ms' | 'Dr' })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  required
                >
                  {titles.map((title) => (
                    <option key={title} value={title}>
                      {title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  First Name
                </label>
                <input
                  type="text"
                  value={formData.first_name}
                  onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Last Name
                </label>
                <input
                  type="text"
                  value={formData.last_name}
                  onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Username
                </label>
                <input
                  type="text"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  required
                />
                {!editingUser && (
                  <p className="text-xs text-gray-500 mt-1">
                    Username will be auto-generated from first and last name
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  disabled={!!editingUser}
                />
                {editingUser && (
                  <p className="text-xs text-gray-500 mt-1">Email cannot be changed after user creation</p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Employee ID (Optional)
                </label>
                <input
                  type="text"
                  value={formData.employee_id}
                  onChange={(e) => setFormData({ ...formData, employee_id: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Phone Number
                </label>
                <div className="relative">
                  <input
                    type="tel"
                    value={formData.phone_number}
                    onChange={(e) => setFormData({ ...formData, phone_number: e.target.value })}
                    placeholder="+94716265567"
                    className={`w-full px-3 py-2 border ${
                      phoneDuplicateWarning.exists ? 'border-yellow-500 pr-10' : 'border-gray-300'
                    } rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent`}
                    required
                  />
                  {phoneDuplicateWarning.exists && (
                    <div className="absolute right-2 top-1/2 transform -translate-y-1/2">
                      <AlertCircle className="w-5 h-5 text-yellow-500" title={`Already registered to ${phoneDuplicateWarning.user}`} />
                    </div>
                  )}
                  {checkingPhone && (
                    <div className="absolute right-2 top-1/2 transform -translate-y-1/2">
                      <div className="w-5 h-5 border-2 border-yellow-500 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  )}
                </div>
                {phoneDuplicateWarning.exists && (
                  <p className="text-xs text-yellow-600 mt-1">
                    ⚠️ This phone number is already registered to {phoneDuplicateWarning.user}
                  </p>
                )}
                <p className="text-xs text-gray-500 mt-1">
                  Must start with +94 followed by 9 digits (e.g., +94716265567)
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Temporary Password {editingUser && '(leave blank to keep current)'}
                  {!editingUser && (
                    <span className="text-xs text-gray-500 ml-1">
                      (simple password - min 6 chars, letters/numbers only)
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                    required={!editingUser}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-gray-700 focus:outline-none"
                  >
                    {showPassword ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Role
                </label>
                <select
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>

              {error && (
                <div className="text-red-600 text-sm bg-red-50 p-3 rounded-lg">
                  {error}
                </div>
              )}

              <div className="flex space-x-3 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false)
                    setEditingUser(null)
                    setFormData({ 
                      username: '', 
                      email: '', 
                      password: '', 
                      role: 'Sales Rep',
                      title: 'Mr',
                      first_name: '',
                      last_name: '',
                      employee_id: '',
                      phone_number: ''
                    })
                    setError('')
                    setShowPassword(false)
                    setPhoneDuplicateWarning({exists: false})
                  }}
                  className="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || phoneDuplicateWarning.exists}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
                >
                  {loading ? 'Saving...' : editingUser ? 'Update' : 'Add User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}