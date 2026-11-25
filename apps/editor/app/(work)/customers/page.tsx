import { whatsappNumber } from '@kitchen/quote/proposal'
import { type Customer, CustomerList } from '@/components/work/customer-list'
import { shopProjects } from '@/lib/shop-projects'

export const dynamic = 'force-dynamic'

/** Customers are who the projects are for; the same phone is the same person. */
export default async function CustomersPage() {
  const customers = new Map<string, Customer>()
  for (const project of await shopProjects()) {
    const { name, phone, address } = project.customer
    if (!name && !phone) continue
    const number = whatsappNumber(phone)
    const key = number ?? `${name.trim().toLowerCase()}|${phone.trim()}`
    const customer = customers.get(key) ?? { key, name, phone, address, chat: number, projects: [] }
    customer.name ||= name
    customer.address ||= address
    customer.projects.push({
      id: project.id,
      name: project.name,
      status: project.order.status,
      total: project.order.total,
      paid: project.order.paid,
      currency: project.order.currency,
    })
    customers.set(key, customer)
  }
  return <CustomerList customers={[...customers.values()]} />
}
