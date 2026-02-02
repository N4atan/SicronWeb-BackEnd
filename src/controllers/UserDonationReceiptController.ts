import { Request, Response } from 'express'

import { UserRole } from '../entities/User'
import { UserDonationReceipt } from '../entities/UserDonationReceipt'
import { UserDonationItem } from '../entities/UserDonationItem'

import { UserDonationReceiptRepository } from '../repositories/UserDonationReceiptRepository'
import { NGORepository } from '../repositories/NGORepository'
import { ProductRepository } from '../repositories/ProductRepository'
import { NGOProductRepository } from '../repositories/NGOProductRepository'
import { NGOProductController } from './NGOProductController'
import { SupplierProductRepository } from '../repositories/SupplierProductRepository'

export class UserDonationReceiptController {
  private static receiptRepository = new UserDonationReceiptRepository()
  private static ngoRepository = new NGORepository()
  private static productRepository = new ProductRepository()
  private static ngoProductRepository = new NGOProductRepository()

  static async create(req: Request, res: Response): Promise<Response> {
    const { ngo_uuid, fileUrl, items } = req.body; // items: [{ product_uuid, quantity }]

    if (!ngo_uuid || !fileUrl || !items || !Array.isArray(items) || items.length === 0)
      return res.status(400).json({ message: 'Campos obrigatórios: ngo_uuid, fileUrl e items (array)' });

    let ngo = req.ngo;
    if (!ngo && ngo_uuid) {
      ngo = await UserDonationReceiptController.ngoRepository.findByUUID(ngo_uuid) || undefined;
    }

    if (!ngo)
      return res.status(404).json({ message: 'ONG não encontrada' });

    // 1. Validate All Items First
    const validItems: any[] = [];
    const supplierProductRepository = new SupplierProductRepository();

    for (const item of items) {
      const { product_uuid, quantity } = item;
      const qty = Number(quantity);

      if (!product_uuid || isNaN(qty) || qty <= 0) continue;

      const product = await UserDonationReceiptController.productRepository.findByUUID(product_uuid);
      if (!product) {
        return res.status(404).json({ message: `Produto não encontrado: ${product_uuid}` });
      }

      const ngoProduct = await UserDonationReceiptController.ngoProductRepository.find(ngo, product);

      if (!ngoProduct) {
        return res.status(400).json({ message: `A ONG não está solicitando o produto: ${product.name}` });
      }

      if (ngoProduct.collected_quantity + qty > ngoProduct.quantity) {
        const remaining = ngoProduct.quantity - ngoProduct.collected_quantity;
        return res.status(400).json({
          message: `Quantidade excede a meta para o produto: ${product.name}. Restam apenas ${remaining}.`
        });
      }

      validItems.push({ product, ngoProduct, qty });
    }

    if (validItems.length === 0) {
      return res.status(400).json({ message: "Nenhum item válido para doação." });
    }

    // 2. Create Receipt & Process Items
    const receipt = new UserDonationReceipt({
      user: req.user!,
      ngo,
      fileUrl,
      amount: 0
    });

    const savedReceipt = await UserDonationReceiptController.receiptRepository.createAndSave(receipt);
    const donationItems = [];
    let totalDonationValue = 0;

    for (const validItem of validItems) {
      const { product, ngoProduct, qty } = validItem;

      ngoProduct.collected_quantity += qty;

      // Auto-Close Campaign if Goal Met
      if (ngoProduct.collected_quantity >= ngoProduct.quantity) {
        ngoProduct.active = false;
      }

      await UserDonationReceiptController.ngoProductRepository.save(ngoProduct);

      let itemValue = 0;
      const supplierProducts = await supplierProductRepository.repository.find({
        where: { product: { uuid: product.uuid } }
      });

      if (supplierProducts.length > 0) {
        const sumPrices = supplierProducts.reduce((sum: number, sp: any) => sum + Number(sp.price), 0);
        const avgPrice = sumPrices / supplierProducts.length;
        itemValue = avgPrice * qty;
      }

      totalDonationValue += itemValue;

      const donationItem = new UserDonationItem({
        product: product,
        quantity: qty,
        donationReceipt: savedReceipt
      });

      donationItems.push(donationItem);
    }

    savedReceipt.items = donationItems;
    savedReceipt.amount = totalDonationValue;

    if (ngo.wallet === undefined) ngo.wallet = 0;
    ngo.wallet = Number(ngo.wallet) + totalDonationValue;

    await UserDonationReceiptController.ngoRepository.save(ngo);
    await UserDonationReceiptController.receiptRepository.save(savedReceipt);

    return res.status(201).location(`/donations/${savedReceipt.uuid}`).send();
  }


  static async query(req: Request, res: Response): Promise<Response> {
    const { ngo_uuid, user_uuid } = req.query
    const filters: any = {}

    if (ngo_uuid) filters.ngo = { uuid: String(ngo_uuid) }
    if (user_uuid) filters.user = { uuid: String(user_uuid) }

    if (req.user!.role === UserRole.ADMIN)
      return res.status(200).json({ donations: await this.receiptRepository.findAll({ where: filters }) })

    if (req.user!.role === UserRole.USER)
      filters.user = { uuid: req.user!.uuid }

    if (req.user!.role === UserRole.NGO_MANAGER || req.user!.role === UserRole.NGO_EMPLOYER)
      filters.ngo = { manager: { uuid: req.user!.uuid } }

    const donations = await this.receiptRepository.findAll({ where: filters })
    return res.status(200).json({ donations })
  }
}
