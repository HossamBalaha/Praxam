// Inventory.rs — compiles + runs through `rustc` (the runtime registry's Rust entry).
// Convention: camelCase variables, PascalCase structs and impls.

/// One item in the inventory.
#[derive(Debug)]
struct Item {
    /// The item name.
    name: String,
    /// The units in stock.
    units: u32,
}

/// The running inventory.
struct Inventory {
    /// Every item in the store.
    items: Vec<Item>,
}

impl Inventory {
    /// Build an empty inventory.
    fn New() -> Self {
        Inventory { items: Vec::new() }
    }

    /// Add units of one item.
    fn Add(&mut self, name: &str, units: u32) {
        // Reuse the existing row when the item is already stocked.
        if let Some(item) = self.items.iter_mut().find(|item| item.name == name) {
            item.units += units;
            return;
        }
        self.items.push(Item { name: name.to_string(), units });
    }

    /// The total units across every item.
    fn TotalUnits(&self) -> u32 {
        self.items.iter().map(|item| item.units).sum()
    }
}

// The demo entry point.
fn main() {
    let mut inventory = Inventory::New();
    inventory.Add("screw", 120);
    inventory.Add("bolt", 80);
    inventory.Add("screw", 30);
    println!("{:?}", inventory.items);
    println!("total units: {}", inventory.TotalUnits());
}
