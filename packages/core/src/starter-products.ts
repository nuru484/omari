import { z } from "zod";

import type { ProductKind } from "./catalogue";
import type { BusinessCategory } from "./onboarding";
import { Money } from "./amounts";
import { zMoney } from "./schemas";

/**
 * Omari's own list of what shops in Ghana sell, to choose from instead of
 * typing. It gives a product its name, its category, how it is counted and
 * whether it goes out of date. It gives no price and no barcode: those are
 * the shop's to say, and a wrong one would be charged or scanned.
 */
export interface StarterProduct {
  baseUnit: string;
  category: string;
  /** Goes out of date: its batches are kept unless the shop says no. */
  expires: boolean;
  kind: ProductKind;
  name: string;
  /** A second way it is commonly sold, where the size is the same everywhere. */
  pack: null | { holds: number; name: string };
}

interface Shelf {
  category: string;
  expires?: true;
  /** The businesses this shelf is offered to first. */
  for: readonly BusinessCategory[];
  /** Name, or "Name | counted in", or "Name | counted in | pack of 24". */
  items: readonly string[];
  kind?: ProductKind;
}

const SHELVES: readonly Shelf[] = [
  {
    category: "Water and soft drinks",
    expires: true,
    for: ["RETAIL", "FOOD"],
    items: [
      "Sachet Water 500ml | sachet | bag of 30",
      "Bottled Water 500ml | bottle",
      "Bottled Water 750ml | bottle",
      "Bottled Water 1.5L | bottle",
      "Coca-Cola 300ml Glass | bottle | crate of 24",
      "Coca-Cola 350ml | bottle",
      "Coca-Cola 500ml | bottle",
      "Coca-Cola 1.5L | bottle",
      "Fanta Orange 350ml | bottle",
      "Fanta Orange 500ml | bottle",
      "Fanta Cocktail 500ml | bottle",
      "Sprite 350ml | bottle",
      "Sprite 500ml | bottle",
      "Pepsi 500ml | bottle",
      "Mirinda Orange 500ml | bottle",
      "7UP 500ml | bottle",
      "Bel Cola 350ml | bottle",
      "Bigoo Cocktail 350ml | bottle",
      "Alvaro Pear 330ml | bottle",
      "Malta Guinness 330ml Bottle | bottle",
      "Malta Guinness 330ml Can | can",
      "Schweppes Tonic Water 330ml | can",
      "Kalyppo Orange 250ml | pack",
      "Kalyppo Pineapple 250ml | pack",
      "Fruit Juice 1L | pack",
      "Energy Drink 250ml Can | can",
      "Energy Drink 500ml | bottle",
      "Sobolo 500ml | bottle",
      "Ice Block | block",
    ],
  },
  {
    category: "Beer, wine and spirits",
    for: ["RETAIL", "FOOD"],
    items: [
      "Club Beer 625ml | bottle | crate of 12",
      "Star Beer 625ml | bottle | crate of 12",
      "Guinness Foreign Extra Stout 330ml | bottle",
      "Heineken 330ml | bottle",
      "Smirnoff Ice 330ml | bottle",
      "Orijin Beer 330ml | bottle",
      "Alomo Bitters 200ml | bottle",
      "Alomo Bitters 750ml | bottle",
      "Local Gin 750ml | bottle",
      "Red Wine 750ml | bottle",
      "White Wine 750ml | bottle",
      "Sparkling Wine 750ml | bottle",
      "Whisky 750ml | bottle",
      "Vodka 750ml | bottle",
    ],
  },
  {
    category: "Milk, tea and cocoa",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Milo 20g Sachet | sachet",
      "Milo 200g | tin",
      "Milo 400g | tin",
      "Bournvita 400g | tin",
      "Richoco 500g | pack",
      "Ideal Milk 160g | tin",
      "Peak Evaporated Milk 160g | tin",
      "Carnation Milk 160g | tin",
      "Peak Milk Powder 400g | tin",
      "Nido Milk Powder 400g | tin",
      "Cowbell Milk Powder 12g Sachet | sachet",
      "Cowbell Milk Powder 350g | pack",
      "Condensed Milk 397g | tin",
      "Lipton Yellow Label Tea, 25 Bags | box",
      "Lipton Yellow Label Tea, 50 Bags | box",
      "Green Tea, 25 Bags | box",
      "Nescafe Classic 50g | jar",
      "Nescafe 3 in 1 Sachet | sachet",
      "Fresh Yoghurt 500ml | bottle",
      "FanYogo Strawberry | piece",
      "FanIce Vanilla | piece",
      "FanChoco | piece",
    ],
  },
  {
    category: "Breakfast and bread",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Sugar Bread | loaf",
      "Butter Bread | loaf",
      "Tea Bread | loaf",
      "Brown Bread | loaf",
      "Corn Flakes 500g | box",
      "Golden Morn 500g | pack",
      "Cerelac Wheat 400g | tin",
      "Quaker Oats 500g | tin",
      "White Oats 500g | pack",
      "Tom Brown 500g | pack",
      "Blue Band Margarine 250g | tub",
      "Blue Band Margarine 450g | tub",
      "Peanut Butter 350g | jar",
      "Strawberry Jam 340g | jar",
      "Chocolate Spread 350g | jar",
      "Honey 500g | bottle",
      "Fresh Egg | piece | crate of 30",
    ],
  },
  {
    category: "Rice, grains and flour",
    for: ["RETAIL", "MARKET"],
    items: [
      "Perfumed Rice 1kg | bag",
      "Perfumed Rice 5kg | bag",
      "Perfumed Rice 25kg | bag",
      "Local Rice 5kg | bag",
      "Local Rice 25kg | bag",
      "Broken Rice, Loose | kg",
      "Maize, Loose | olonka",
      "Millet, Loose | olonka",
      "Sorghum, Loose | olonka",
      "Beans, Loose | olonka",
      "Black-eyed Beans 1kg | pack",
      "Bambara Beans, Loose | olonka",
      "Groundnut, Loose | olonka",
      "Gari, Loose | olonka",
      "Gari 1kg | pack",
      "Wheat Flour 1kg | pack",
      "Wheat Flour 50kg | bag",
      "Corn Dough | kg",
      "Cassava Dough | kg",
      "Kokonte Flour 1kg | pack",
      "Fufu Powder 700g | box",
      "Banku Mix 1kg | pack",
      "Semolina 1kg | pack",
    ],
  },
  {
    category: "Pasta and noodles",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Spaghetti 500g | pack",
      "Macaroni 500g | pack",
      "Indomie Onion Chicken 70g | pack",
      "Indomie Chicken 70g | pack",
      "Indomie Super Pack 120g | pack",
      "Instant Noodles Cup | cup",
    ],
  },
  {
    category: "Oil, spices and cooking",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Frytol Cooking Oil 500ml | bottle",
      "Frytol Cooking Oil 1L | bottle",
      "Frytol Cooking Oil 5L | gallon",
      "Sunflower Oil 1L | bottle",
      "Palm Oil 1L | bottle",
      "Coconut Oil 500ml | bottle",
      "Gino Tomato Paste 70g Sachet | sachet",
      "Gino Tomato Paste 400g | tin",
      "Tomato Paste 210g | tin",
      "Tomato Ketchup 340g | bottle",
      "Mayonnaise 473ml | jar",
      "Maggi Cube | cube",
      "Onga Seasoning Sachet | sachet",
      "Royco Cube | cube",
      "Iodated Salt 1kg | pack",
      "White Sugar 1kg | pack",
      "Brown Sugar 1kg | pack",
      "Sugar Cubes 500g | box",
      "Curry Powder 100g | pack",
      "Dried Thyme 50g | pack",
      "Ground Black Pepper 50g | pack",
      "Ground Ginger 50g | pack",
      "Garlic Powder 50g | pack",
      "Shito 350g | jar",
      "Vinegar 500ml | bottle",
      "Soy Sauce 200ml | bottle",
      "Baking Powder 100g | tin",
      "Dry Yeast 11g | sachet",
      "Vanilla Essence 60ml | bottle",
    ],
  },
  {
    category: "Tinned food",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Sardines in Oil 125g | tin",
      "Mackerel in Tomato Sauce 155g | tin",
      "Mackerel in Tomato Sauce 425g | tin",
      "Tuna Flakes 160g | tin",
      "Exeter Corned Beef 340g | tin",
      "Luncheon Meat 340g | tin",
      "Baked Beans 400g | tin",
      "Sweet Corn 340g | tin",
      "Green Peas 400g | tin",
    ],
  },
  {
    category: "Biscuits, sweets and snacks",
    expires: true,
    for: ["RETAIL"],
    items: [
      "Digestive Biscuit | pack",
      "Cream Crackers 200g | pack",
      "Shortbread Biscuit | pack",
      "Malt and Milk Biscuit | pack",
      "Chocolate Cream Biscuit | pack",
      "Cabin Biscuit | pack",
      "Pringles Original 165g | tube",
      "Potato Crisps 50g | pack",
      "Plantain Chips | pack",
      "Popcorn | pack",
      "Roasted Groundnut | pack",
      "Chin Chin | pack",
      "Golden Tree Chocolate 50g | bar",
      "Kingsbite Chocolate 100g | bar",
      "Chocolate Bar | bar",
      "Toffee | piece",
      "Mint Sweet | piece",
      "Lollipop | piece",
      "Chewing Gum | pack",
    ],
  },
  {
    category: "Frozen food",
    expires: true,
    for: ["RETAIL", "MARKET"],
    items: [
      "Whole Chicken | kg",
      "Chicken Thighs | kg",
      "Chicken Wings | kg",
      "Chicken Drumsticks | kg",
      "Gizzard | kg",
      "Turkey Tail | kg",
      "Beef | kg",
      "Goat Meat | kg",
      "Pork | kg",
      "Sausage | pack",
      "Salmon (Mackerel) | kg",
      "Red Fish | kg",
      "Tilapia | kg",
      "Cassava Fish | kg",
      "Shrimp | kg",
      "Mixed Vegetables 1kg | pack",
      "Frozen Chips 1kg | pack",
    ],
  },
  {
    category: "Laundry and cleaning",
    for: ["RETAIL"],
    items: [
      "Omo Washing Powder 30g | sachet",
      "Omo Washing Powder 500g | pack",
      "Ariel Washing Powder 500g | pack",
      "So Klin Washing Powder 500g | pack",
      "Key Soap Bar | bar",
      "Sunlight Bar Soap | bar",
      "Sunlight Dishwashing Liquid 400ml | bottle",
      "Bleach 1L | bottle",
      "Toilet Cleaner 500ml | bottle",
      "Disinfectant 500ml | bottle",
      "Dettol Antiseptic 250ml | bottle",
      "Floor Cleaner 1L | bottle",
      "Glass Cleaner 500ml | bottle",
      "Fabric Softener 750ml | bottle",
      "Starch 500g | pack",
      "Scouring Sponge | piece",
      "Steel Wool | piece",
      "Long Broom | piece",
      "Local Broom | piece",
      "Mop | piece",
      "Bucket 10L | piece",
      "Bin Liners | roll",
      "Air Freshener 300ml | can",
      "Insecticide Spray 300ml | can",
      "Mosquito Coil | box",
    ],
  },
  {
    category: "Body and face care",
    for: ["RETAIL", "PHARMACY"],
    items: [
      "Geisha Soap 150g | bar",
      "Lux Soap 150g | bar",
      "Dettol Soap 110g | bar",
      "Lifebuoy Soap 110g | bar",
      "Black Soap | bar",
      "Shower Gel 500ml | bottle",
      "Bath Sponge | piece",
      "Colgate Toothpaste 140g | tube",
      "Pepsodent Toothpaste 140g | tube",
      "Close Up Toothpaste 140g | tube",
      "Toothbrush | piece",
      "Mouthwash 250ml | bottle",
      "Vaseline Petroleum Jelly 100ml | jar",
      "Vaseline Petroleum Jelly 250ml | jar",
      "Nivea Body Lotion 400ml | bottle",
      "Shea Butter 250g | jar",
      "Baby Oil 200ml | bottle",
      "Roll-on Deodorant 50ml | piece",
      "Body Spray 150ml | can",
      "Perfume 100ml | bottle",
      "Talcum Powder 200g | tin",
      "Shaving Stick | piece",
      "Shaving Cream 100g | tube",
      "Cotton Wool 100g | pack",
      "Cotton Buds | pack",
      "Hand Sanitizer 100ml | bottle",
    ],
  },
  {
    category: "Tissue, pads and diapers",
    for: ["RETAIL", "PHARMACY"],
    items: [
      "Toilet Roll | roll",
      "Toilet Roll, 10 Pack | pack",
      "Kitchen Towel | roll",
      "Facial Tissue | box",
      "Pocket Tissue | pack",
      "Wet Wipes | pack",
      "Sanitary Pads | pack",
      "Panty Liners | pack",
      "Baby Diapers, Small | pack",
      "Baby Diapers, Medium | pack",
      "Baby Diapers, Large | pack",
      "Baby Diapers, Extra Large | pack",
      "Adult Diapers | pack",
    ],
  },
  {
    category: "Household",
    for: ["RETAIL", "OTHER"],
    items: [
      "Matches | box",
      "Candle | piece",
      "Gas Lighter | piece",
      "AA Battery | piece",
      "AAA Battery | piece",
      "Torch Light | piece",
      "LED Bulb 9W | piece",
      "LED Bulb 15W | piece",
      "Extension Board | piece",
      "Padlock | piece",
      "Disposable Cups | pack",
      "Disposable Plates | pack",
      "Take-away Pack | piece",
      "Aluminium Foil | roll",
      "Cling Film | roll",
      "Black Polythene Bag | piece",
      "Carrier Bag | piece",
      "Charcoal | bag",
    ],
  },
  {
    category: "Phone and accessories",
    for: ["OTHER", "RETAIL"],
    items: [
      "MTN Airtime GHS 5 | card",
      "MTN Airtime GHS 10 | card",
      "Telecel Airtime GHS 5 | card",
      "AT Airtime GHS 5 | card",
      "USB-C Charger | piece",
      "Micro USB Charger | piece",
      "USB-C Cable | piece",
      "Lightning Cable | piece",
      "Power Bank 10,000mAh | piece",
      "Power Bank 20,000mAh | piece",
      "Wired Earphones | piece",
      "Wireless Earbuds | piece",
      "Bluetooth Speaker | piece",
      "Phone Case | piece",
      "Screen Protector | piece",
      "Memory Card 32GB | piece",
      "Memory Card 64GB | piece",
      "USB Flash Drive 32GB | piece",
      "SIM Card | piece",
    ],
  },
  {
    category: "Stationery",
    for: ["OTHER", "RETAIL"],
    items: [
      "Exercise Book, 40 Leaves | piece",
      "Exercise Book, 80 Leaves | piece",
      "Note Book A4 | piece",
      "Note Book A5 | piece",
      "Blue Pen | piece",
      "Black Pen | piece",
      "Red Pen | piece",
      "HB Pencil | piece",
      "Eraser | piece",
      "Pencil Sharpener | piece",
      "Ruler 30cm | piece",
      "Mathematical Set | set",
      "Crayons, 12 Colours | pack",
      "Marker | piece",
      "Highlighter | piece",
      "Correction Fluid | piece",
      "Glue Stick | piece",
      "Sellotape | roll",
      "A4 Paper, 500 Sheets | ream",
      "Brown Envelope A4 | piece",
      "Flat File | piece",
      "Stapler | piece",
      "Staple Pins | box",
      "School Bag | piece",
    ],
  },
  {
    category: "Hair and beauty",
    for: ["OTHER", "RETAIL"],
    items: [
      "Shampoo 400ml | bottle",
      "Hair Conditioner 400ml | bottle",
      "Hair Relaxer | jar",
      "Hair Food 150g | jar",
      "Hair Gel 500g | jar",
      "Braiding Hair | pack",
      "Weave-on 14 Inch | pack",
      "Wig | piece",
      "Hair Net | piece",
      "Comb | piece",
      "Hair Brush | piece",
      "Nail Polish | bottle",
      "Nail Polish Remover 100ml | bottle",
      "Lipstick | piece",
      "Lip Gloss | piece",
      "Face Powder | piece",
      "Foundation | piece",
      "Eye Pencil | piece",
      "False Eyelashes | pair",
      "Hair Clipper | piece",
    ],
  },
  {
    category: "Clothing and shoes",
    for: ["OTHER", "MARKET"],
    items: [
      "Men's T-shirt | piece",
      "Men's Shirt | piece",
      "Men's Trousers | piece",
      "Men's Boxer Shorts | piece",
      "Ladies' Dress | piece",
      "Ladies' Blouse | piece",
      "Ladies' Skirt | piece",
      "Ladies' Underwear | piece",
      "Brassiere | piece",
      "Children's Wear | set",
      "School Uniform | set",
      "Socks | pair",
      "Belt | piece",
      "Cap | piece",
      "Slippers | pair",
      "Ladies' Sandals | pair",
      "Men's Sandals | pair",
      "Sneakers | pair",
      "School Shoes | pair",
      "Handbag | piece",
      "Wax Print Cloth | yard",
      "Lace Cloth | yard",
      "Kente Cloth | yard",
      "Plain Cotton Cloth | yard",
    ],
  },
  {
    category: "Building and hardware",
    for: ["OTHER"],
    items: [
      "Cement 50kg | bag",
      "Iron Rod 12mm | piece",
      "Iron Rod 16mm | piece",
      "Binding Wire | kg",
      "Roofing Sheet | piece",
      "Common Nails 3 Inch | kg",
      "Roofing Nails | kg",
      "Wood Screws | box",
      "Emulsion Paint 4L | gallon",
      "Oil Paint 4L | gallon",
      "Paint Brush 4 Inch | piece",
      "Paint Roller | piece",
      "Thinner 1L | bottle",
      "PVC Pipe 1/2 Inch | piece",
      "PVC Pipe 4 Inch | piece",
      "PVC Glue | tin",
      "Water Tap | piece",
      "Electric Cable 1.5mm | yard",
      "Electric Cable 2.5mm | yard",
      "Wall Socket | piece",
      "Light Switch | piece",
      "Insulation Tape | roll",
      "Hammer | piece",
      "Screwdriver Set | set",
      "Shovel | piece",
      "Wheelbarrow | piece",
      "Door Lock | piece",
      "Hinges | pair",
    ],
  },
  {
    category: "Vegetables",
    for: ["MARKET"],
    items: [
      "Fresh Tomatoes | crate",
      "Fresh Tomatoes, Loose | bowl",
      "Onion | bag",
      "Onion, Loose | bowl",
      "Red Pepper | bowl",
      "Green Pepper | piece",
      "Scotch Bonnet (Kpakpo Shito) | bowl",
      "Garden Eggs | bowl",
      "Okro | bowl",
      "Cabbage | piece",
      "Carrot | bunch",
      "Cucumber | piece",
      "Lettuce | piece",
      "Spring Onion | bunch",
      "Kontomire | bunch",
      "Ginger | bowl",
      "Garlic | bowl",
      "Turkey Berries | bowl",
    ],
  },
  {
    category: "Tubers and plantain",
    for: ["MARKET"],
    items: [
      "Yam (Pona) | tuber",
      "Yam (Dente) | tuber",
      "Cassava | tuber",
      "Cocoyam | tuber",
      "Sweet Potato | tuber",
      "Irish Potato | kg",
      "Ripe Plantain | bunch",
      "Unripe Plantain | bunch",
    ],
  },
  {
    category: "Fruit",
    for: ["MARKET"],
    items: [
      "Banana | bunch",
      "Orange | piece",
      "Pineapple | piece",
      "Mango | piece",
      "Pawpaw | piece",
      "Watermelon | piece",
      "Avocado Pear | piece",
      "Apple | piece",
      "Grapes | pack",
      "Lemon | piece",
      "Lime | piece",
      "Coconut | piece",
    ],
  },
  {
    category: "Fish, meat and stew",
    for: ["MARKET"],
    items: [
      "Smoked Herrings | bowl",
      "Smoked Salmon | piece",
      "Smoked Tuna | piece",
      "Dried Anchovies (Keta School Boys) | bowl",
      "Koobi (Salted Tilapia) | piece",
      "Momoni | piece",
      "Dried Shrimp | bowl",
      "Fresh Crab | piece",
      "Snails | piece",
      "Wele (Cow Hide) | piece",
      "Agushi | bowl",
      "Groundnut Paste | bowl",
      "Dawadawa | piece",
      "Palm Nut | bowl",
    ],
  },
  {
    category: "Pain and fever",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Paracetamol 500mg Tablets | strip",
      "Paracetamol Syrup 125mg/5ml 100ml | bottle",
      "Ibuprofen 200mg Tablets | strip",
      "Ibuprofen 400mg Tablets | strip",
      "Ibuprofen Suspension 100mg/5ml 100ml | bottle",
      "Diclofenac 50mg Tablets | strip",
      "Diclofenac Gel 30g | tube",
      "Aspirin 75mg Tablets | strip",
      "Aspirin 300mg Tablets | strip",
      "Efpac Tablets | strip",
      "Pain Relief Balm | jar",
    ],
  },
  {
    category: "Malaria",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Artemether-Lumefantrine 20/120mg Tablets | pack",
      "Artemether-Lumefantrine 80/480mg Tablets | pack",
      "Artemether-Lumefantrine Suspension | bottle",
      "Artesunate-Amodiaquine Tablets | pack",
      "Malaria Test Kit (RDT) | piece",
      "Insecticide-treated Net | piece",
      "Mosquito Repellent Cream | tube",
    ],
  },
  {
    category: "Cough, cold and allergy",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Cough Syrup, Adult 100ml | bottle",
      "Cough Syrup, Children 100ml | bottle",
      "Herbal Cough Mixture 200ml | bottle",
      "Cold and Flu Tablets | strip",
      "Throat Lozenges | pack",
      "Cetirizine 10mg Tablets | strip",
      "Loratadine 10mg Tablets | strip",
      "Chlorpheniramine 4mg Tablets | strip",
      "Saline Nasal Drops 10ml | bottle",
      "Menthol Inhaler | piece",
    ],
  },
  {
    category: "Stomach and digestion",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Oral Rehydration Salts | sachet",
      "Zinc 20mg Tablets | strip",
      "Loperamide 2mg Capsules | strip",
      "Omeprazole 20mg Capsules | strip",
      "Antacid Suspension 200ml | bottle",
      "Antacid Tablets | strip",
      "Hyoscine Butylbromide 10mg Tablets | strip",
      "Bisacodyl 5mg Tablets | strip",
      "Albendazole 400mg Tablet | piece",
      "Mebendazole 500mg Tablet | piece",
      "Gripe Water 150ml | bottle",
    ],
  },
  {
    category: "Prescription medicines",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Amoxicillin 500mg Capsules | strip",
      "Amoxicillin Suspension 125mg/5ml 100ml | bottle",
      "Amoxicillin-Clavulanate 625mg Tablets | pack",
      "Azithromycin 500mg Tablets | pack",
      "Ciprofloxacin 500mg Tablets | strip",
      "Metronidazole 400mg Tablets | strip",
      "Cefuroxime 500mg Tablets | pack",
      "Doxycycline 100mg Capsules | strip",
      "Amlodipine 5mg Tablets | strip",
      "Amlodipine 10mg Tablets | strip",
      "Lisinopril 10mg Tablets | strip",
      "Losartan 50mg Tablets | strip",
      "Nifedipine Retard 20mg Tablets | strip",
      "Bendroflumethiazide 2.5mg Tablets | strip",
      "Metformin 500mg Tablets | strip",
      "Glibenclamide 5mg Tablets | strip",
      "Atorvastatin 20mg Tablets | strip",
      "Salbutamol Inhaler 100mcg | piece",
      "Prednisolone 5mg Tablets | strip",
      "Fluconazole 150mg Capsule | piece",
    ],
  },
  {
    category: "Vitamins and supplements",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Vitamin C 500mg Tablets | strip",
      "Vitamin C 1000mg Effervescent | tube",
      "Vitamin B Complex Tablets | strip",
      "Multivitamin Tablets | bottle",
      "Multivitamin Syrup, Children 100ml | bottle",
      "Folic Acid 5mg Tablets | strip",
      "Ferrous Sulphate 200mg Tablets | strip",
      "Iron Tonic 200ml | bottle",
      "Calcium with Vitamin D Tablets | bottle",
      "Cod Liver Oil Capsules | bottle",
      "Glucose Powder 400g | tin",
    ],
  },
  {
    category: "Skin, eye and first aid",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Clotrimazole Cream 20g | tube",
      "Hydrocortisone Cream 1% 15g | tube",
      "Calamine Lotion 100ml | bottle",
      "Antiseptic Cream 30g | tube",
      "Povidone-Iodine Solution 100ml | bottle",
      "Methylated Spirit 200ml | bottle",
      "Hydrogen Peroxide 100ml | bottle",
      "Chloramphenicol Eye Drops 10ml | bottle",
      "Adhesive Plaster | piece",
      "Gauze Bandage | roll",
      "Crepe Bandage | roll",
      "Zinc Oxide Plaster Tape | roll",
      "Examination Gloves | box",
      "Face Mask | piece",
      "Syringe 5ml | piece",
    ],
  },
  {
    category: "Family and personal health",
    expires: true,
    for: ["PHARMACY"],
    items: [
      "Male Condoms, 3 Pack | pack",
      "Emergency Contraceptive Pill | pack",
      "Combined Contraceptive Pill | pack",
      "Pregnancy Test Kit | piece",
      "Infant Formula Stage 1 400g | tin",
      "Infant Formula Stage 2 400g | tin",
      "Feeding Bottle 250ml | piece",
      "Blood Glucose Test Strips | box",
      "Digital Thermometer | piece",
      "Blood Pressure Monitor | piece",
    ],
  },
  {
    category: "Meals",
    for: ["FOOD"],
    items: [
      "Jollof Rice with Chicken | plate",
      "Jollof Rice with Fish | plate",
      "Fried Rice with Chicken | plate",
      "Plain Rice with Stew | plate",
      "Waakye | plate",
      "Waakye with Egg and Fish | plate",
      "Banku with Tilapia | plate",
      "Banku with Okro Stew | plate",
      "Fufu with Light Soup | plate",
      "Fufu with Groundnut Soup | plate",
      "Fufu with Palm Nut Soup | plate",
      "Omo Tuo with Groundnut Soup | plate",
      "Tuo Zaafi with Ayoyo | plate",
      "Kenkey with Fish | plate",
      "Kokonte with Groundnut Soup | plate",
      "Red Red (Gobe) | plate",
      "Ampesi with Kontomire Stew | plate",
      "Yam Chips with Chicken | plate",
      "Potato Chips with Chicken | plate",
      "Indomie with Egg | plate",
      "Indomie Special | plate",
      "Assorted Fried Rice | plate",
    ],
    kind: "UNTRACKED",
  },
  {
    category: "Grills and snacks",
    for: ["FOOD"],
    items: [
      "Grilled Tilapia | piece",
      "Grilled Chicken, Quarter | piece",
      "Fried Chicken | piece",
      "Fried Fish | piece",
      "Beef Khebab | stick",
      "Sausage Khebab | stick",
      "Kelewele | portion",
      "Fried Yam | portion",
      "Meat Pie | piece",
      "Fish Pie | piece",
      "Sausage Roll | piece",
      "Spring Roll | piece",
      "Samosa | piece",
      "Doughnut | piece",
      "Bofrot | piece",
      "Chicken Burger | piece",
      "Beef Burger | piece",
      "Chicken Shawarma | piece",
      "Pizza, Medium | piece",
      "Pizza, Large | piece",
      "Boiled Egg | piece",
    ],
    kind: "UNTRACKED",
  },
  {
    category: "Breakfast and hot drinks",
    for: ["FOOD"],
    items: [
      "Tea with Bread | portion",
      "Milo with Bread | portion",
      "Coffee | cup",
      "Hausa Koko with Koose | portion",
      "Oats Porridge | cup",
      "Rice Water | cup",
      "Fried Egg with Bread | portion",
      "Fruit Smoothie | cup",
      "Fresh Orange Juice | cup",
    ],
    kind: "UNTRACKED",
  },
];

const read = (shelf: Shelf, line: string): StarterProduct => {
  const [name = "", unit = "piece", pack] = line
    .split("|")
    .map((part) => part.trim());
  const [, packName, holds] = /^(\w+) of (\d+)$/.exec(pack ?? "") ?? [];
  return {
    baseUnit: unit,
    category: shelf.category,
    expires: shelf.expires ?? false,
    kind: shelf.kind ?? "STOCKED",
    name,
    pack: packName && holds ? { holds: Number(holds), name: packName } : null,
  };
};

/** Every product of the list, by its name: names are never repeated. */
export const STARTER_PRODUCTS: readonly StarterProduct[] = SHELVES.flatMap(
  (shelf) => shelf.items.map((line) => read(shelf, line)),
);

/** The list's categories, those of this kind of business first. */
export const starterCategories = (business: BusinessCategory): string[] =>
  [
    ...SHELVES.filter((shelf) => shelf.for.includes(business)),
    ...SHELVES.filter((shelf) => !shelf.for.includes(business)),
  ].map(({ category }) => category);

/** Whether a category of the list is meant for this kind of business. */
export const isStarterFor = (
  category: string,
  business: BusinessCategory,
): boolean =>
  SHELVES.some(
    (shelf) => shelf.category === category && shelf.for.includes(business),
  );

/** What a shop takes from the list, each at its own price. */
export const zStarterChoice = z.strictObject({
  items: z
    .array(
      z.strictObject({
        name: z.string().max(120),
        /** Pesewas for the pack, where the product has one and it is sold too. */
        packPrice: zMoney
          .refine((price) => price > 0n, "Must be more than nothing")
          .optional(),
        /** Pesewas for one of what it is counted in. */
        price: zMoney.refine(
          (price) => price > 0n,
          "Must be more than nothing",
        ),
        /** Keep batches and their last days for it. */
        tracksBatches: z.boolean(),
      }),
    )
    .min(1)
    .max(300),
});
export type StarterChoice = z.input<typeof zStarterChoice>;

/** What the list needs to know of a shop: its trade, and what it has already. */
export interface StarterView {
  category: BusinessCategory;
  taken: string[];
}

/** How taking from the list went. */
export interface StarterResult {
  added: number;
  /** Already among the shop's products, so left as they were. */
  skipped: string[];
}

/** What has been typed for one product that is ticked. */
export interface StarterChosen {
  packPrice: string;
  price: string;
  tracksBatches: boolean;
}

/** A product just ticked: no price yet, and its dates kept if it goes out of date. */
export const starterFresh = ({
  expires,
  kind,
}: StarterProduct): StarterChosen => ({
  packPrice: "",
  price: "",
  tracksBatches: expires && kind === "STOCKED",
});

/** A price as typed, on the wire; null when it is not one, or is nothing. */
export function starterPrice(text: string): null | string {
  try {
    const amount = Money.parse(text.trim().replaceAll(",", "") || "x");
    return amount > 0n ? Money.toWire(amount) : null;
  } catch {
    return null;
  }
}

/**
 * What is ready to add: ticked, and priced. A pack price left empty means
 * it is not sold by the pack; one typed wrong holds the product back.
 */
export const starterReady = (
  chosen: ReadonlyMap<string, StarterChosen>,
): StarterChoice["items"] =>
  [...chosen].flatMap(([name, { packPrice, price: typed, tracksBatches }]) => {
    const price = starterPrice(typed);
    const pack = starterPrice(packPrice);
    if (!price || (packPrice.trim() !== "" && !pack)) return [];
    return [
      { name, price, tracksBatches, ...(pack ? { packPrice: pack } : {}) },
    ];
  });
