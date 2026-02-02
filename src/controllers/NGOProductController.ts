import { Request, Response } from 'express'

import { NGOProduct } from '../entities/NGOProduct';
import { UserRole } from '../entities/User';

import { NGOProductRepository } from '../repositories/NGOProductRepository';
import { ProductRepository } from '../repositories/ProductRepository';

export class NGOProductController {
    private static ngoProductRepository = new NGOProductRepository()
    private static productRepository = new ProductRepository()

    static async create(req: Request, res: Response): Promise<Response> {
        const {
            name,
            quantity,
            notes
        } = req.body

        if (!name || quantity === undefined)
            return res.status(400).json({ message: 'Campos obrigatórios' })

        const product = await NGOProductController.productRepository.findByName(name)
        if (!product)
            return res.status(404).json({ message: 'Produto não encontrado' })

        // Procura por campanha ATIVA (pois o repository.find agora filtra active: true)
        const exists = await NGOProductController.ngoProductRepository.find(req.ngo!, product);

        if (exists) {
            // Se já existe uma campanha ATIVA, retornamos Erro 409.
            return res.status(409).json({ message: 'Já existe uma campanha ativa para este produto. Encerre-a antes de criar uma nova.' });
        }

        const ngoProduct = new NGOProduct({
            ngo: req.ngo!,
            product,
            quantity,
            notes,
            active: true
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

        // Soft Delete: Apenas desativa a campanha para manter histórico
        const product = req.ngoProduct!;
        product.active = false;
        await NGOProductController.ngoProductRepository.save(product);

        return res.status(204).end()
    }
}
