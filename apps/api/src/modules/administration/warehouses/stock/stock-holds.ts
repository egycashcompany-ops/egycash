// The ledger's answer to "does something still hold this warehouse?" (OD-70 B; P5 plan §7.5):
// registered with the warehouse feature at module load, so a retirement asks it. What a store still
// holds has to be moved out or written off first.
import { registerWarehouseHoldChecker } from '../warehouses/index';
import { holdsStock } from './stock-balance.data';

registerWarehouseHoldChecker('holdsStock', holdsStock);
