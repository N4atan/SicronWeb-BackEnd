import { Request, Response } from 'express'

import { NGOProduct } from '../entities/NGOProduct';
import { UserRole } from '../entities/User';

import { NGOProductRepository } from '../repositories/NGOProductRepository';
import { ProductRepository } from '../repositories/ProductRepository';
import { SupplierProductRepository } from '../repositories/SupplierProductRepository';

export class NGOProductController {
    private static ngoProductRepository = new NGOProductRepository()
    private static productRepository = new ProductRepository()
    private static supplierProductRepository = new SupplierProductRepository()

    static async create(req: Request, res: Response): Promise<Response> {
        const {
            name,
            quantity,
            notes,
            supplier_product_id
        } = req.body

        if (!name || quantity === undefined)
            return res.status(400).json({ message: 'Campos obrigatórios' })

        const product = await NGOProductController.productRepository.findByName(name)
        if (!product)
            return res.status(404).json({ message: 'Produto não encontrado' })

        // Procura por campanha ATIVA
        const exists = await NGOProductController.ngoProductRepository.find(req.ngo!, product);

        if (exists) {
            return res.status(409).json({ message: 'Já existe uma campanha ativa para este produto. Encerre-a antes de criar uma nova.' });
        }

        let supplierProduct = null;
        if (supplier_product_id) {
            supplierProduct = await NGOProductController.supplierProductRepository.findById(Number(supplier_product_id));
            if (!supplierProduct) return res.status(404).json({ message: 'Oferta do fornecedor não encontrada.' });

            // Stock Reservation (Lastreamento / Direct Backing)
            if (supplierProduct.availableQuantity < quantity) {
                // If requested more than available? 
                // Plan: "O sistema realiza uma reserva imediata... Caso necessidade seja maior... pode fracionar"
                // Here we block if not enough.
                return res.status(400).json({ message: `Estoque insuficiente. O fornecedor possui apenas ${supplierProduct.availableQuantity} itens.` });
            }

            // Deduct Stock (Reservation)
            supplierProduct.availableQuantity -= quantity;
            await NGOProductController.supplierProductRepository.save(supplierProduct);
        }

        const ngoProduct = new NGOProduct({
            ngo: req.ngo!,
            product,
            quantity,
            notes,
            active: true,
            supplierProduct: supplierProduct || undefined
        })

        const created = await NGOProductController.ngoProductRepository.createAndSave(ngoProduct)
        return res.status(201).json(created)
    }

    static async update(req: Request, res: Response): Promise<Response> {
        const ngoProduct = req.ngoProduct!

        const { quantity, notes } = req.body

        if (quantity !== undefined)
            ngoProduct.quantity = quantity

        if (notes !== undefined)
            ngoProduct.notes = notes

        await NGOProductController.ngoProductRepository.save(ngoProduct)
        return res.status(204).end()
    }

    static async delete(req: Request, res: Response): Promise<Response> {
        // Soft Delete & Restock Logic
        const ngoProduct = req.ngoProduct!;

        // If active and linked to a supplier, restore stock
        if (ngoProduct.active && ngoProduct.supplierProduct) {
            const remaining = ngoProduct.quantity - ngoProduct.collected_quantity;

            if (remaining > 0) {
                // Fetch fresh supplier product to be safe
                const spRepo = new SupplierProductRepository();
                const supplierProduct = await spRepo.findById(ngoProduct.supplierProduct.id);

                if (supplierProduct) {
                    supplierProduct.availableQuantity += remaining;
                    await spRepo.save(supplierProduct);
                }
            }
        }

        ngoProduct.active = false;
        await NGOProductController.ngoProductRepository.save(ngoProduct);

        return res.status(204).end()
    }

    static async listBySupplier(req: Request, res: Response): Promise<Response> {
        const { supplierUuid } = req.params;
        if (!supplierUuid) return res.status(400).json({ message: "Supplier UUID required" });

        const list = await NGOProductController.ngoProductRepository.findForSupplier(supplierUuid);
        return res.status(200).json(list);
    }
}
